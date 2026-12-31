package app

// Native Agent Client Protocol (ACP) runner for agent CLIs that speak ACP over
// stdio JSON-RPC (Antigravity `agy acp --stdio` and Grok `grok agent stdio`).
//
// Unlike one-shot stream-json CLIs, ACP gives SuperLeo native streaming chunks,
// session/load resume, graceful session/cancel, MCP server injection on
// session/new, plan mode for read-only debates/reviews, and bidirectional
// session/request_permission prompts wired directly into SuperLeo's approval
// cards without needing a loopback MCP bridge.

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"os/exec"
	"regexp"
	"sort"
	"strings"
	"sync"
	"sync/atomic"

	"github.com/liliang-cn/superleo/internal/acp"
	"github.com/liliang-cn/superleo/internal/backend"
)

// isACPAgent reports whether agent is a built-in ACP stdio JSON-RPC agent.
func isACPAgent(agent string) bool { return agent == "agy" || agent == "grok" }

// customACPTool returns a user-defined CodingTool that speaks ACP, if any.
func (a *App) customACPTool(agent string) (backend.CodingTool, bool) {
	if a == nil {
		return backend.CodingTool{}, false
	}
	a.mu.Lock()
	var tools []backend.CodingTool
	if a.settings != nil {
		tools = a.settings.ExternalAgents.Custom
	}
	a.mu.Unlock()
	for _, t := range tools {
		if t.ID == agent && isCustomACPTool(t) {
			return t, true
		}
	}
	return backend.CodingTool{}, false
}

// isACPAgentFor reports whether agent (built-in or custom CodingTool) speaks ACP.
func (a *App) isACPAgentFor(agent string) bool {
	if isACPAgent(agent) {
		return true
	}
	_, ok := a.customACPTool(agent)
	return ok
}

// acpBinaryOf resolves the executable path for an ACP agent.
func acpBinaryOf(agent string, ext backend.ExternalAgents) (string, error) {
	if p := strings.TrimSpace(ext.Binaries[agent]); p != "" {
		st, err := os.Stat(p)
		if err != nil || st.IsDir() {
			return "", fmt.Errorf("%s is not installed here", agent)
		}
		return p, nil
	}
	for _, t := range ext.Custom {
		if t.ID == agent && isCustomACPTool(t) {
			if cmdBin, _ := customACPCommand(t); cmdBin != "" {
				if p, err := exec.LookPath(cmdBin); err == nil {
					return p, nil
				}
				if st, err := os.Stat(cmdBin); err == nil && !st.IsDir() {
					return cmdBin, nil
				}
				return "", fmt.Errorf("%s (%s) is not installed here", agent, cmdBin)
			}
		}
	}
	for _, c := range installedCLIs(ext.Binaries) {
		if c.Name == agent && c.Binary != "" {
			return c.Binary, nil
		}
	}
	if p, err := exec.LookPath(agent); err == nil {
		return p, nil
	}
	return "", fmt.Errorf("%s is not installed here", agent)
}

// acpExtAndBinary checks ExternalAgents settings and resolves the binary for
// an ACP agent without going through agentexec's provider registry (which has
// no dialect for Grok).
func (a *App) acpExtAndBinary(agent string) (backend.ExternalAgents, string, error) {
	a.mu.Lock()
	var ext backend.ExternalAgents
	if a.settings != nil {
		ext = a.settings.ExternalAgents
	}
	a.mu.Unlock()
	if !ext.Enabled {
		return ext, "", errors.New("agent CLIs are switched off in Settings (External agents)")
	}
	for _, d := range ext.Disabled {
		if strings.EqualFold(strings.TrimSpace(d), agent) {
			return ext, "", fmt.Errorf("%s is switched off here (external_agents.disabled)", agent)
		}
	}
	bin, err := acpBinaryOf(agent, ext)
	if err != nil {
		return ext, "", err
	}
	return ext, bin, nil
}

// grokACPArgs is the argv after the grok binary. --no-memory is a top-level
// flag, so it comes before agent; --model and --always-approve are agent
// flags, so they come before stdio. Read-only does not pass --always-approve:
// the permission callback refuses anything that is not a read.
func grokACPArgs(model string, ask, readOnly bool) []string {
	args := []string{"--no-memory", "agent", "--no-leader"}
	if m := strings.TrimSpace(model); m != "" {
		args = append(args, "--model", m)
	}
	if !ask && !readOnly {
		args = append(args, "--always-approve")
	}
	return append(args, "stdio")
}

// grokAuthMethod picks how to sign the ACP session in, from the methods
// initialize advertised. cached_token uses the login from `grok login`;
// xai.api_key is used only when advertised and XAI_API_KEY is set. No methods
// means the server is already signed in and authenticate is skipped.
func grokAuthMethod(methods []acp.AuthMethod) (string, error) {
	if len(methods) == 0 {
		return "", nil
	}
	have := map[string]bool{}
	for _, m := range methods {
		have[m.ID] = true
	}
	if have["cached_token"] {
		return "cached_token", nil
	}
	if have["xai.api_key"] && os.Getenv("XAI_API_KEY") != "" {
		return "xai.api_key", nil
	}
	return "", errors.New("grok is not signed in; run grok login first")
}

// grokSessionMeta is the _meta object Grok's session/new and session/load take.
// rules is appended to grok's own prompt; yoloMode is per-session always-approve
// for unattended runs.
func grokSessionMeta(systemPrompt string, ask, readOnly bool) map[string]any {
	meta := map[string]any{}
	if p := strings.TrimSpace(systemPrompt); p != "" {
		meta["rules"] = p
	}
	if !ask && !readOnly {
		meta["yoloMode"] = true
	}
	if len(meta) == 0 {
		return nil
	}
	return meta
}

// acpArgsFor builds the CLI arguments for starting an ACP stdio server.
func acpArgsFor(agent string, ask, readOnly bool) []string {
	return acpArgsForRun(agent, ask, readOnly, false)
}

// acpArgsForRun builds the CLI arguments for starting an ACP stdio server.
// Queen runs on agy pass --process-per-session (required by agy acp for
// client-configured HTTP MCP servers) and --include-default-customizations=false
// (keeping the user's own global rules, skills and hooks out of the queen run).
func acpArgsForRun(agent string, ask, readOnly, queen bool) []string {
	if agent != "agy" {
		return []string{"acp", "--stdio"}
	}
	args := []string{"acp", "--stdio"}
	if queen {
		args = append(args, "--process-per-session", "--include-default-customizations=false")
	}
	switch {
	case readOnly:
		args = append(args, "--sandbox")
	case !ask:
		args = append(args, "--dangerously-skip-permissions")
	}
	return args
}

// startACPRun launches one CLI run over native ACP stdio JSON-RPC and returns
// the initial running summary immediately while driving the turn in the
// background.
func (a *App) startACPRun(o cliStart, run *CLIRun, ext backend.ExternalAgents, binary string) (CLIRun, error) {
	ctx, cancel := backend.WithLimit(context.Background(), ext.Timeout())

	s := a.cliStore()
	s.mu.Lock()
	s.runs[run.ID] = run
	s.cancels[run.ID] = cancel
	if o.Watch != nil {
		s.watch[run.ID] = o.Watch
	}
	if o.Done != nil {
		s.done[run.ID] = o.Done
	}
	out := summaryOf(run)
	payload := runPayload(run)
	s.mu.Unlock()
	a.emit("cli:run", payload)

	go a.driveACPRun(ctx, cancel, o, run, binary)
	return out, nil
}

func (a *App) driveACPRun(ctx context.Context, cancel context.CancelFunc, o cliStart, run *CLIRun, binary string) {
	defer cancel()

	envMap := map[string]string{"SUPERLEO_CLI_RUN": run.ID}
	for k, v := range backend.DetachedProxyEnv() {
		envMap[k] = v
	}
	if envMap["HTTPS_PROXY"] != "" {
		envMap["NODE_USE_ENV_PROXY"] = "1"
	}
	if o.Queen != nil {
		for k, v := range o.Queen.Env {
			envMap[k] = v
		}
	}
	envList := make([]string, 0, len(envMap))
	for k, v := range envMap {
		envList = append(envList, k+"="+v)
	}
	sort.Strings(envList)

	var (
		mu          sync.Mutex
		prompting   atomic.Bool
		textBuf     strings.Builder
		fullAnswer  strings.Builder
		seenTools   = map[string]string{}
		doneResults = map[string]bool{}
		stderrLast  string
		stderrCount int
	)

	flushText := func() {
		mu.Lock()
		chunk := strings.TrimSpace(textBuf.String())
		textBuf.Reset()
		mu.Unlock()
		if chunk != "" {
			a.addCLIEvent(run, CLIRunEvent{Kind: "text", Text: cliClip(chunk, cliRunTextMax)})
		}
	}

	onUpdate := func(u acp.Update) {
		// Per ACP spec, session/load replays prior turns' session/update
		// notifications (agent_message_chunk, tool_call, etc.) before
		// returning. Drop everything until session/prompt actually starts
		// so historical turns never leak into the new reply.
		if !prompting.Load() {
			return
		}
		switch u.SessionUpdate {
		case "agent_thought_chunk":
			if t := u.ChunkText(); t != "" {
				a.addCLIEvent(run, CLIRunEvent{Kind: "thought", Text: t})
			}
			return
		case "agent_message_chunk":
			if t := u.ChunkText(); t != "" {
				mu.Lock()
				textBuf.WriteString(t)
				fullAnswer.WriteString(t)
				mu.Unlock()
				a.addCLIEvent(run, CLIRunEvent{Kind: "delta", Text: t})
			}
		case "tool_call":
			flushText()
			id := u.ToolCallID
			name := u.ToolName()
			detail := acpToolDetail(u)
			mu.Lock()
			_, already := seenTools[id]
			if id != "" {
				seenTools[id] = name
			}
			mu.Unlock()
			if !already || id == "" {
				a.addCLIEvent(run, CLIRunEvent{Kind: "tool", Tool: name, Detail: detail, CallID: id})
			}
		case "tool_call_update":
			if u.Status != "completed" && u.Status != "failed" && u.Status != "error" && u.Status != "cancelled" {
				return
			}
			id := u.ToolCallID
			mu.Lock()
			if id != "" && doneResults[id] {
				mu.Unlock()
				return
			}
			if id != "" {
				doneResults[id] = true
			}
			name := firstNonEmpty(seenTools[id], u.ToolName())
			mu.Unlock()
			outText := u.OutputText()
			a.addCLIEvent(run, CLIRunEvent{
				Kind:   "result",
				Tool:   name,
				CallID: id,
				Text:   cliClip(outText, cliRunTextMax),
				Failed: u.ToolFailed(),
			})
		}
	}

	onPermission := func(pctx context.Context, req acp.PermissionRequest) acp.PermissionDecision {
		toolName := req.ToolCall.ToolName()
		if o.ReadOnly {
			if acpReadOnlyAllowed(req.ToolCall) {
				return acp.PermissionDecision{Allow: true}
			}
			a.addCLIEvent(run, CLIRunEvent{Kind: "note", Tool: toolName, Text: "blocked in read-only mode", Failed: true})
			return acp.PermissionDecision{Allow: false}
		}
		if !run.Ask {
			return acp.PermissionDecision{Allow: true}
		}
		if o.Queen != nil && acpQueenToolAllowed(o.Queen, req.ToolCall) {
			return acp.PermissionDecision{Allow: true}
		}
		allowed, _ := a.approveCLITool(pctx, run.ID, toolName, req.ToolCall.ToolInput())
		return acp.PermissionDecision{Allow: allowed, Cancel: pctx.Err() != nil}
	}

	onStderr := func(line string) {
		slog.Debug("acp stderr", "agent", run.Agent, "run", run.ID, "line", cliClip(line, 240))
		mu.Lock()
		stderrLast = line
		stderrCount++
		n := stderrCount
		mu.Unlock()
		if n <= cliStderrEvents {
			a.addCLIEvent(run, CLIRunEvent{Kind: "note", Text: cliClip(line, 300)})
		}
	}

	poolKey := acpPoolKey{
		Agent:    run.Agent,
		Session:  run.Session,
		Cwd:      run.Cwd,
		Model:    run.Model,
		Ask:      run.Ask,
		ReadOnly: o.ReadOnly,
		Queen:    o.Queen != nil,
	}
	var (
		client    *acp.Client
		err       error
		warmHit   bool
		resumed   bool
		sessionID string
		sysPrompt string
	)
	if run.Session != "" {
		if pooled := a.acpSessionPool().take(poolKey); pooled != nil {
			client = pooled
			warmHit = true
			resumed = true
			sessionID = run.Session
			client.SetHandlers(onUpdate, onPermission, onStderr)
			slog.Info("acp warm pool hit", "agent", run.Agent, "session", sessionID)
		}
	}

	keepWarm := false
	defer func() {
		if client == nil {
			return
		}
		if keepWarm && sessionID != "" && client.Alive() {
			k := poolKey
			k.Session = sessionID
			a.acpSessionPool().put(k, client)
			return
		}
		_ = client.Close()
	}()

	s := a.cliStore()
	if !warmHit {
		args := a.acpStartArgs(run.Agent, run.Model, run.Ask, o.ReadOnly, o.Queen != nil)
		// Start with background context so a warm pooled client outlives this
		// turn's ctx; individual turns cancel cleanly via PromptBlocks(ctx).
		client, err = acp.Start(context.Background(), acp.Config{
			Binary:            binary,
			Args:              args,
			Dir:               run.Cwd,
			Env:               envList,
			ClientName:        "superleo",
			ClientVer:         "1.0.0",
			EnableClientTools: true,
			ReadOnly:          o.ReadOnly,
			OnUpdate:          onUpdate,
			OnPermission:      onPermission,
			OnStderr:          onStderr,
		})
		if err != nil {
			a.finishCLIRun(run, func(r *CLIRun) {
				r.State, r.Error = "failed", fmt.Sprintf("could not start %s acp: %v", run.Agent, err)
			})
			return
		}
	}

	s.mu.Lock()
	run.PID = client.PID()
	s.mu.Unlock()

	if !warmHit {
		initRes, err := client.Initialize(ctx)
		if err != nil {
			a.finishACPWithError(run, ctx, err, &mu, &stderrLast)
			return
		}
		if run.Agent == "grok" {
			method, err := grokAuthMethod(initRes.AuthMethods)
			if err != nil {
				a.finishACPWithError(run, ctx, err, &mu, &stderrLast)
				return
			}
			if method != "" {
				if err := client.Authenticate(ctx, method); err != nil {
					a.finishACPWithError(run, ctx, fmt.Errorf("could not sign grok in: %w", err), &mu, &stderrLast)
					return
				}
			}
		}

		var mcpServers []acp.MCPServer
		if o.Queen != nil {
			mcpServers = acpMCPServersFromKit(o.Queen)
			sysPrompt = o.Queen.SystemPrompt
		}

		var appendPrompt string
		var meta map[string]any
		if run.Agent == "grok" {
			meta = grokSessionMeta(sysPrompt, run.Ask, o.ReadOnly)
		} else {
			appendPrompt = sysPrompt
		}

		var sess acp.SessionResult
		if run.Session != "" {
			sess, err = client.LoadSession(ctx, acp.LoadSessionParams{
				SessionID:          run.Session,
				Cwd:                run.Cwd,
				MCPServers:         mcpServers,
				AppendSystemPrompt: appendPrompt,
				Meta:               meta,
			})
			if err == nil {
				resumed = true
			} else {
				slog.Warn("acp session/load failed; starting fresh session", "agent", run.Agent, "session", run.Session, "error", err)
				sess, err = client.NewSession(ctx, acp.NewSessionParams{
					Cwd:                run.Cwd,
					MCPServers:         mcpServers,
					AppendSystemPrompt: appendPrompt,
					Meta:               meta,
				})
			}
		} else {
			sess, err = client.NewSession(ctx, acp.NewSessionParams{
				Cwd:                run.Cwd,
				MCPServers:         mcpServers,
				AppendSystemPrompt: appendPrompt,
				Meta:               meta,
			})
		}
		if err != nil {
			a.finishACPWithError(run, ctx, err, &mu, &stderrLast)
			return
		}
		sessionID = firstNonEmpty(sess.SessionID, run.Session)
		if sessionID != "" {
			s.mu.Lock()
			run.Session = sessionID
			payload := runPayload(run)
			s.mu.Unlock()
			a.emit("cli:run", payload)
		}

		if o.ReadOnly {
			if err := client.SetMode(ctx, sessionID, "plan"); err != nil {
				slog.Warn("acp set_mode plan failed", "agent", run.Agent, "error", err)
			}
		}
		if run.Agent != "grok" && run.Model != "" {
			if err := client.SetModel(ctx, sessionID, run.Model); err != nil {
				a.finishACPWithError(run, ctx, fmt.Errorf("model %s: %w", run.Model, err), &mu, &stderrLast)
				return
			}
		}
		// Grok's user config often defaults reasoning_effort to xhigh, making
		// ordinary queen chat turns take a minute before first words. Set medium
		// on queen sessions (best-effort; ignored if unsupported by the model).
		if run.Agent == "grok" && o.Queen != nil {
			if err := client.SetConfigOption(ctx, sessionID, "reasoning_effort", "medium"); err != nil {
				slog.Debug("grok set_config_option reasoning_effort skipped", "error", err)
			}
		}
	}

	promptToSend := run.Prompt
	// Grok 2.x agent-host ignores _meta.rules on session/new, so on a fresh
	// queen session we prepend the queen instructions to the opening turn.
	if run.Agent == "grok" && !resumed && strings.TrimSpace(sysPrompt) != "" {
		promptToSend = "<superleo_system_instructions>\n" + strings.TrimSpace(sysPrompt) + "\n</superleo_system_instructions>\n\n" + run.Prompt
	}

	prompting.Store(true)
	res, err := client.PromptBlocks(ctx, sessionID, acpPromptBlocks(promptToSend))
	prompting.Store(false)

	// If a warm pooled subprocess exited/EOF'd before emitting any answer,
	// transparently discard it and retry once on a fresh cold-started client.
	mu.Lock()
	warmEmpty := strings.TrimSpace(fullAnswer.String()) == ""
	mu.Unlock()
	if warmHit && err != nil && warmEmpty && ctx.Err() == nil {
		slog.Info("acp warm pool client closed before answer; retrying fresh", "agent", run.Agent, "session", sessionID, "error", err)
		_ = client.Close()
		client = nil
		warmHit = false
		resumed = false

		args := a.acpStartArgs(run.Agent, run.Model, run.Ask, o.ReadOnly, o.Queen != nil)
		client, err = acp.Start(context.Background(), acp.Config{
			Binary:            binary,
			Args:              args,
			Dir:               run.Cwd,
			Env:               envList,
			ClientName:        "superleo",
			ClientVer:         "1.0.0",
			EnableClientTools: true,
			ReadOnly:          o.ReadOnly,
			OnUpdate:          onUpdate,
			OnPermission:      onPermission,
			OnStderr:          onStderr,
		})
		if err == nil {
			s.mu.Lock()
			run.PID = client.PID()
			s.mu.Unlock()
			var initRes acp.InitializeResult
			initRes, err = client.Initialize(ctx)
			if err == nil && run.Agent == "grok" {
				var method string
				method, err = grokAuthMethod(initRes.AuthMethods)
				if err == nil && method != "" {
					err = client.Authenticate(ctx, method)
				}
			}
			if err == nil {
				var mcpServers []acp.MCPServer
				if o.Queen != nil {
					mcpServers = acpMCPServersFromKit(o.Queen)
					sysPrompt = o.Queen.SystemPrompt
				}
				var appendPrompt string
				var meta map[string]any
				if run.Agent == "grok" {
					meta = grokSessionMeta(sysPrompt, run.Ask, o.ReadOnly)
				} else {
					appendPrompt = sysPrompt
				}
				var sess acp.SessionResult
				sess, err = client.LoadSession(ctx, acp.LoadSessionParams{
					SessionID:          run.Session,
					Cwd:                run.Cwd,
					MCPServers:         mcpServers,
					AppendSystemPrompt: appendPrompt,
					Meta:               meta,
				})
				if err == nil {
					resumed = true
				} else {
					sess, err = client.NewSession(ctx, acp.NewSessionParams{
						Cwd:                run.Cwd,
						MCPServers:         mcpServers,
						AppendSystemPrompt: appendPrompt,
						Meta:               meta,
					})
				}
				if err == nil {
					sessionID = firstNonEmpty(sess.SessionID, run.Session)
					if o.ReadOnly {
						_ = client.SetMode(ctx, sessionID, "plan")
					}
					if run.Agent != "grok" && run.Model != "" {
						err = client.SetModel(ctx, sessionID, run.Model)
					}
					if err == nil && run.Agent == "grok" && o.Queen != nil {
						_ = client.SetConfigOption(ctx, sessionID, "reasoning_effort", "medium")
					}
				}
			}
			if err == nil {
				promptToSend = run.Prompt
				if run.Agent == "grok" && !resumed && strings.TrimSpace(sysPrompt) != "" {
					promptToSend = "<superleo_system_instructions>\n" + strings.TrimSpace(sysPrompt) + "\n</superleo_system_instructions>\n\n" + run.Prompt
				}
				prompting.Store(true)
				res, err = client.PromptBlocks(ctx, sessionID, acpPromptBlocks(promptToSend))
				prompting.Store(false)
			}
		}
	}
	flushText()
	mu.Lock()
	answer := strings.TrimSpace(fullAnswer.String())
	errTail := stderrLast
	mu.Unlock()

	usage := res.EffectiveUsage()
	if err != nil {
		a.finishCLIRun(run, func(r *CLIRun) {
			r.In = int(usage.InputTokens + usage.CachedReadTokens)
			r.Out = int(usage.OutputTokens + usage.ThoughtTokens)
			r.Cache = int(usage.CachedReadTokens)
			if answer != "" {
				r.Summary = cliClip(answer, cliRunTextMax)
			}
			switch {
			case errors.Is(err, context.Canceled) || ctx.Err() == context.Canceled:
				r.State, r.Error = "cancelled", "stopped"
			case errors.Is(err, context.DeadlineExceeded) || ctx.Err() == context.DeadlineExceeded:
				r.State, r.Error = "failed", "timed out"
			default:
				r.State, r.Error = "failed", firstNonEmpty(err.Error(), errTail)
			}
		})
		return
	}

	if ctx.Err() == nil && res.StopReason != "cancelled" && res.StopReason != "canceled" {
		keepWarm = true
	}

	a.finishCLIRun(run, func(r *CLIRun) {
		r.In = int(usage.InputTokens + usage.CachedReadTokens)
		r.Out = int(usage.OutputTokens + usage.ThoughtTokens)
		r.Cache = int(usage.CachedReadTokens)
		if answer != "" {
			r.Summary = cliClip(answer, cliRunTextMax)
		}
		if res.StopReason == "cancelled" || res.StopReason == "canceled" {
			r.State, r.Error = "cancelled", "stopped"
		} else {
			r.State = "done"
		}
	})
}

func (a *App) acpStartArgs(agent, model string, ask, readOnly, queen bool) []string {
	if a.acpArgsFn != nil {
		return a.acpArgsFn(agent, ask, readOnly)
	}
	if agent == "grok" {
		return grokACPArgs(model, ask, readOnly)
	}
	if tool, ok := a.customACPTool(agent); ok {
		if _, args := customACPCommand(tool); len(args) > 0 {
			return args
		}
	}
	return acpArgsForRun(agent, ask, readOnly, queen)
}

// acpQueenToolAllowed reports whether an ACP permission prompt is for an MCP
// tool the queen's kit already permits without asking (such as hive, whose
// cluster-changing calls go through SuperLeo's own approval gate).
func acpQueenToolAllowed(kit *QueenKit, tc acp.Update) bool {
	if kit == nil || len(kit.Allowed) == 0 {
		return false
	}
	allowed := allowedServers(kit)
	name := strings.TrimSpace(tc.ToolName())
	if name == "search_tool" {
		return true
	}
	if rest, ok := strings.CutPrefix(name, "mcp__"); ok {
		server, _, _ := strings.Cut(rest, "__")
		if server != "" && allowed[server] {
			return true
		}
		for _, rule := range kit.Allowed {
			if rule == name {
				return true
			}
		}
	}
	in := tc.ToolInput()
	if len(in) == 0 {
		return false
	}
	server := firstStringField(in, "ServerName", "serverName", "server_name", "server")
	if server == "" {
		// Grok's use_tool carries "tool_name": "<server>__<tool>".
		if tn := firstStringField(in, "tool_name", "toolName"); tn != "" {
			tn = strings.TrimPrefix(tn, "mcp__")
			if s, tool, ok := strings.Cut(tn, "__"); ok && s != "" {
				if allowed[s] {
					return true
				}
				want := "mcp__" + s + "__" + tool
				for _, rule := range kit.Allowed {
					if rule == want {
						return true
					}
				}
			}
		}
		return false
	}
	if allowed[server] {
		return true
	}
	tool := firstStringField(in, "ToolName", "toolName", "tool_name", "tool")
	if tool == "" {
		return false
	}
	want := "mcp__" + server + "__" + tool
	for _, rule := range kit.Allowed {
		if rule == want {
			return true
		}
	}
	return false
}

func firstStringField(m map[string]any, keys ...string) string {
	for _, k := range keys {
		if s, ok := m[k].(string); ok && strings.TrimSpace(s) != "" {
			return strings.TrimSpace(s)
		}
	}
	return ""
}

func (a *App) finishACPWithError(run *CLIRun, ctx context.Context, err error, mu *sync.Mutex, stderrLast *string) {
	mu.Lock()
	tail := *stderrLast
	mu.Unlock()
	a.finishCLIRun(run, func(r *CLIRun) {
		switch {
		case errors.Is(err, context.Canceled) || ctx.Err() == context.Canceled:
			r.State, r.Error = "cancelled", "stopped"
		case errors.Is(err, context.DeadlineExceeded) || ctx.Err() == context.DeadlineExceeded:
			r.State, r.Error = "failed", "timed out"
		default:
			msg := err.Error()
			if tail != "" && !strings.Contains(msg, tail) {
				msg += ": " + cliClip(tail, 200)
			}
			r.State, r.Error = "failed", msg
		}
	})
}

func acpToolDetail(u acp.Update) string {
	if in := u.ToolInput(); len(in) > 0 {
		if tn, ok := in["tool_name"].(string); ok && strings.TrimSpace(tn) != "" {
			if sub, ok := in["tool_input"].(map[string]any); ok && len(sub) > 0 {
				_, detail, _ := toolCallParts(map[string]any{"name": tn, "input": sub})
				if detail != "" {
					return detail
				}
			}
			return cliClip(strings.TrimSpace(tn), 120)
		}
	}
	if t := strings.TrimSpace(u.Title); t != "" {
		return cliClip(t, 120)
	}
	_, detail, _ := toolCallParts(map[string]any{"name": u.ToolName(), "input": u.ToolInput()})
	return detail
}

// acpCortexReadOnlyTools lists read-only CortexDB MCP tool names permitted
// during read-only ACP runs (debates, code reviews). Write/mutation tools
// (memory_save, knowledge_save, memory_update, memory_delete, call_write_tool,
// recall_feedback, etc.) are intentionally excluded.
var acpCortexReadOnlyTools = map[string]bool{
	"knowledge_memory_recall":  true,
	"memory_search":            true,
	"memory_get":               true,
	"memory_standing_rules":    true,
	"knowledge_search":         true,
	"knowledge_get":            true,
	"graph_schema":             true,
	"graph_statistics":         true,
	"graph_cypher_query":       true,
	"graph_property_values":    true,
	"expand_graph":             true,
	"ontology_list":            true,
	"contract_needs_attention": true,
	"codex_activity":           true,
	"sparql_query":             true,
	"search_memory":            true,
	"recall_memory":            true,
	"get_memory":               true,
	"search_knowledge":         true,
	"get_knowledge":            true,
	"vector_search":            true,
	"hybrid_search":            true,
	"list_memories":            true,
	"list_knowledge":           true,
}

// acpCortexServerOnlyReadTools are generic names that are only considered
// read-only when explicitly addressed to a CortexDB MCP server.
var acpCortexServerOnlyReadTools = map[string]bool{
	"call_read_tool": true,
	"find_tools":     true,
}

func isCortexServerName(server string) bool {
	return strings.Contains(strings.ToLower(strings.TrimSpace(server)), "cortexdb")
}

// acpCortexReadOnlyAllowed reports whether tc invokes an explicitly allowlisted
// read-only CortexDB MCP tool (direct mcp__<server>__<tool>, call_mcp_tool,
// Grok's use_tool, or bare CortexDB read tool name).
func acpCortexReadOnlyAllowed(tc acp.Update) bool {
	name := strings.TrimSpace(tc.ToolName())
	lowerName := strings.ToLower(name)
	if rest, ok := strings.CutPrefix(lowerName, "mcp__"); ok {
		if server, tool, ok := strings.Cut(rest, "__"); ok && isCortexServerName(server) {
			return acpCortexReadOnlyTools[tool] || acpCortexServerOnlyReadTools[tool]
		}
		return false
	}
	if acpCortexReadOnlyTools[lowerName] {
		return true
	}
	in := tc.ToolInput()
	if len(in) == 0 {
		return false
	}
	if server := firstStringField(in, "ServerName", "serverName", "server_name", "server"); server != "" {
		if !isCortexServerName(server) {
			return false
		}
		tool := strings.ToLower(firstStringField(in, "ToolName", "toolName", "tool_name", "tool"))
		return acpCortexReadOnlyTools[tool] || acpCortexServerOnlyReadTools[tool]
	}
	if tn := firstStringField(in, "tool_name", "toolName"); tn != "" {
		tn = strings.ToLower(strings.TrimPrefix(tn, "mcp__"))
		if server, tool, ok := strings.Cut(tn, "__"); ok && isCortexServerName(server) {
			return acpCortexReadOnlyTools[tool] || acpCortexServerOnlyReadTools[tool]
		}
		return acpCortexReadOnlyTools[tn]
	}
	return false
}

// acpReadOnlyAllowed reports whether an ACP permission request is purely read-only.
func acpReadOnlyAllowed(tc acp.Update) bool {
	if ro, ok := tc.ReadOnlyMeta(); ok && ro {
		return true
	}
	switch strings.ToLower(tc.Kind) {
	case "read", "search", "think", "fetch":
		return true
	case "edit", "write", "delete", "execute":
		return false
	}
	switch strings.ToLower(tc.ToolName()) {
	case "read_file", "view_file", "grep_search", "find_by_name", "list_dir", "ls", "read", "glob", "grep", "search_tool":
		return true
	}
	return acpCortexReadOnlyAllowed(tc)
}

var acpEnvVarRe = regexp.MustCompile(`\$\{([A-Za-z_][A-Za-z0-9_]*)\}`)

func expandACPEnv(s string, env map[string]string) string {
	return acpEnvVarRe.ReplaceAllStringFunc(s, func(m string) string {
		key := m[2 : len(m)-1]
		if v, ok := env[key]; ok {
			return v
		}
		if v, ok := os.LookupEnv(key); ok {
			return v
		}
		return m
	})
}

// acpMCPServersFromKit translates QueenKit's Claude-shaped MCP entries into
// ACP session/new mcpServers entries, resolving ${VAR} placeholders from
// kit.Env in memory so secrets never appear on argv.
func acpMCPServersFromKit(kit *QueenKit) []acp.MCPServer {
	if kit == nil || len(kit.Servers) == 0 {
		return nil
	}
	out := make([]acp.MCPServer, 0, len(kit.Servers))
	for _, name := range sortedNames(kit.Servers) {
		e, _ := kit.Servers[name].(map[string]any)
		if e == nil {
			continue
		}
		if u, _ := e["url"].(string); strings.TrimSpace(u) != "" {
			srv := acp.MCPServer{
				Type: "http",
				Name: name,
				URL:  expandACPEnv(strings.TrimSpace(u), kit.Env),
			}
			if hdrs, _ := e["headers"].(map[string]any); len(hdrs) > 0 {
				for _, hk := range sortedNames(hdrs) {
					if hv, ok := hdrs[hk].(string); ok {
						srv.Headers = append(srv.Headers, acp.HTTPHeader{
							Name:  hk,
							Value: expandACPEnv(hv, kit.Env),
						})
					}
				}
			}
			out = append(out, srv)
			continue
		}
		if cmd, _ := e["command"].(string); strings.TrimSpace(cmd) != "" {
			srv := acp.MCPServer{
				Name:    name,
				Command: expandACPEnv(strings.TrimSpace(cmd), kit.Env),
			}
			if rawArgs, ok := e["args"].([]any); ok {
				for _, a := range rawArgs {
					if s, ok := a.(string); ok {
						srv.Args = append(srv.Args, expandACPEnv(s, kit.Env))
					}
				}
			} else if strArgs, ok := e["args"].([]string); ok {
				for _, s := range strArgs {
					srv.Args = append(srv.Args, expandACPEnv(s, kit.Env))
				}
			}
			if envRaw, _ := e["env"].(map[string]any); len(envRaw) > 0 {
				for _, ek := range sortedNames(envRaw) {
					if ev, ok := envRaw[ek].(string); ok {
						srv.Env = append(srv.Env, acp.EnvVar{
							Name:  ek,
							Value: expandACPEnv(ev, kit.Env),
						})
					}
				}
			}
			out = append(out, srv)
		}
	}
	return out
}
