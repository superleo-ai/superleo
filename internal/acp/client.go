package acp

// Package acp implements a lightweight stdio JSON-RPC 2.0 client for the
// Agent Client Protocol (ACP), used by SuperLeo to drive Antigravity (`agy acp`)
// and any other ACP-compatible coding agent natively with streaming updates,
// session persistence, graceful cancellation and bidirectional permission prompts.

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Config configures a spawned ACP stdio server process.
type Config struct {
	Binary            string
	Args              []string
	Dir               string
	Env               []string
	ClientName        string
	ClientVer         string
	EnableClientTools bool
	ReadOnly          bool
	OnUpdate          func(Update)
	OnPermission      func(ctx context.Context, req PermissionRequest) PermissionDecision
	OnStderr          func(line string)
}

type rpcError struct {
	Code    int             `json:"code"`
	Message string          `json:"message"`
	Data    json.RawMessage `json:"data,omitempty"`
}

func (e *rpcError) Error() string {
	if e == nil {
		return ""
	}
	if d := strings.TrimSpace(string(e.Data)); d != "" && d != "null" {
		return fmt.Sprintf("acp rpc error %d: %s (%s)", e.Code, e.Message, d)
	}
	return fmt.Sprintf("acp rpc error %d: %s", e.Code, e.Message)
}

type rpcEnvelope struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method,omitempty"`
	Params  json.RawMessage `json:"params,omitempty"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *rpcError       `json:"error,omitempty"`
}

type rpcResponse struct {
	Result json.RawMessage
	Err    error
}

// Client manages one live ACP stdio subprocess and its JSON-RPC session.
type Client struct {
	cfg    Config
	cmd    *exec.Cmd
	stdin  io.WriteCloser
	cancel context.CancelFunc
	life   context.Context

	nextID  atomic.Int64
	writeMu sync.Mutex

	pendMu  sync.Mutex
	pending map[string]chan rpcResponse
	closed  bool
	readErr error
	done    chan struct{}

	handlerMu sync.RWMutex
	terms     *termManager

	closeOnce sync.Once
	waitDone  chan struct{}
	waitErr   error
}

// Start launches the ACP subprocess and begins reading its JSON-RPC frames.
func Start(ctx context.Context, cfg Config) (*Client, error) {
	if strings.TrimSpace(cfg.Binary) == "" {
		return nil, errors.New("acp: binary is empty")
	}
	args := cfg.Args
	if len(args) == 0 {
		args = []string{"acp", "--stdio"}
	}
	if cfg.ClientName == "" {
		cfg.ClientName = "superleo"
	}
	if cfg.ClientVer == "" {
		cfg.ClientVer = "1.0.0"
	}
	life, cancel := context.WithCancel(ctx)
	cmd := exec.Command(cfg.Binary, args...)
	cmd.Dir = cfg.Dir
	if len(cfg.Env) > 0 {
		cmd.Env = mergeEnv(os.Environ(), cfg.Env)
	}
	stdin, err := cmd.StdinPipe()
	if err != nil {
		cancel()
		return nil, fmt.Errorf("acp: stdin pipe: %w", err)
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		cancel()
		return nil, fmt.Errorf("acp: stdout pipe: %w", err)
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		cancel()
		return nil, fmt.Errorf("acp: stderr pipe: %w", err)
	}
	if err := cmd.Start(); err != nil {
		cancel()
		return nil, fmt.Errorf("acp: start %s: %w", cfg.Binary, err)
	}
	c := &Client{
		cfg:      cfg,
		cmd:      cmd,
		stdin:    stdin,
		cancel:   cancel,
		life:     life,
		pending:  map[string]chan rpcResponse{},
		done:     make(chan struct{}),
		terms:    newTermManager(),
		waitDone: make(chan struct{}),
	}
	go c.readStderr(stderr)
	go c.readLoop(stdout)
	go func() {
		c.waitErr = cmd.Wait()
		close(c.waitDone)
	}()
	if ctx.Err() != nil {
		_ = c.Close()
		return nil, ctx.Err()
	}
	return c, nil
}

// PID returns the OS process ID of the running ACP subprocess, or 0.
func (c *Client) PID() int {
	if c.cmd == nil || c.cmd.Process == nil {
		return 0
	}
	return c.cmd.Process.Pid
}

// Alive reports whether the ACP subprocess and stdio loop are still running.
func (c *Client) Alive() bool {
	if c == nil {
		return false
	}
	select {
	case <-c.done:
		return false
	case <-c.waitDone:
		return false
	default:
		return c.life.Err() == nil
	}
}

// SetHandlers swaps the per-turn update, permission, and stderr callbacks on a
// live pooled client without restarting the subprocess.
func (c *Client) SetHandlers(
	onUpdate func(Update),
	onPermission func(ctx context.Context, req PermissionRequest) PermissionDecision,
	onStderr func(line string),
) {
	c.handlerMu.Lock()
	c.cfg.OnUpdate = onUpdate
	c.cfg.OnPermission = onPermission
	c.cfg.OnStderr = onStderr
	c.handlerMu.Unlock()
}

// Initialize performs the ACP initialize handshake.
func (c *Client) Initialize(ctx context.Context) (InitializeResult, error) {
	caps := map[string]any{}
	if c.cfg.EnableClientTools {
		caps["fs"] = map[string]any{
			"readTextFile":  true,
			"writeTextFile": !c.cfg.ReadOnly,
		}
		caps["terminal"] = !c.cfg.ReadOnly
	}
	params := map[string]any{
		"protocolVersion":    ProtocolVersion,
		"clientCapabilities": caps,
		"clientInfo": map[string]any{
			"name":    c.cfg.ClientName,
			"version": c.cfg.ClientVer,
		},
	}
	var out InitializeResult
	err := c.call(ctx, "initialize", params, &out)
	return out, err
}

// Authenticate signs the session in with a method initialize advertised.
func (c *Client) Authenticate(ctx context.Context, methodID string) error {
	return c.call(ctx, "authenticate", map[string]any{
		"methodId": methodID,
		"_meta":    map[string]any{"headless": true},
	}, nil)
}

// NewSession opens a new ACP session in params.Cwd with optional MCP servers
// and appended system prompt or agent-specific _meta.
func (c *Client) NewSession(ctx context.Context, p NewSessionParams) (SessionResult, error) {
	var out SessionResult
	err := c.call(ctx, "session/new", sessionParams(p.Cwd, "", p.MCPServers, p.AppendSystemPrompt, p.Meta), &out)
	return out, err
}

// LoadSession resumes an existing ACP session by ID. Per the ACP spec,
// session/load need not echo sessionId in its result, so p.SessionID is
// preserved when the server omits it.
func (c *Client) LoadSession(ctx context.Context, p LoadSessionParams) (SessionResult, error) {
	var out SessionResult
	err := c.call(ctx, "session/load", sessionParams(p.Cwd, p.SessionID, p.MCPServers, p.AppendSystemPrompt, p.Meta), &out)
	if err == nil && out.SessionID == "" {
		out.SessionID = p.SessionID
	}
	return out, err
}

func sessionParams(cwd, sessionID string, servers []MCPServer, appendPrompt string, extraMeta map[string]any) map[string]any {
	if servers == nil {
		servers = []MCPServer{}
	}
	params := map[string]any{
		"cwd":        cwd,
		"mcpServers": servers,
	}
	if sessionID != "" {
		params["sessionId"] = sessionID
	}
	meta := map[string]any{}
	for k, v := range extraMeta {
		meta[k] = v
	}
	if s := strings.TrimSpace(appendPrompt); s != "" {
		meta["antigravity"] = map[string]any{
			"systemPrompt": map[string]any{"append": s},
		}
	}
	if len(meta) > 0 {
		params["_meta"] = meta
	}
	return params
}

// mergeEnv lays overrides over base so an entry in overrides replaces any
// existing variable with the same name instead of losing to the first match.
func mergeEnv(base, overrides []string) []string {
	overKeys := make(map[string]struct{}, len(overrides))
	for _, kv := range overrides {
		if k, _, ok := strings.Cut(kv, "="); ok {
			overKeys[k] = struct{}{}
		}
	}
	out := make([]string, 0, len(base)+len(overrides))
	for _, kv := range base {
		if k, _, ok := strings.Cut(kv, "="); ok {
			if _, replaced := overKeys[k]; replaced {
				continue
			}
		}
		out = append(out, kv)
	}
	return append(out, overrides...)
}

// SetMode switches the active execution mode (e.g. "default", "auto", "plan").
func (c *Client) SetMode(ctx context.Context, sessionID, modeID string) error {
	return c.call(ctx, "session/set_mode", map[string]any{
		"sessionId": sessionID,
		"modeId":    modeID,
	}, nil)
}

// SetModel selects a model for the session.
func (c *Client) SetModel(ctx context.Context, sessionID, modelID string) error {
	return c.call(ctx, "session/set_model", map[string]any{
		"sessionId": sessionID,
		"modelId":   modelID,
	}, nil)
}

// SetConfigOption sets a session config option (such as reasoning_effort).
func (c *Client) SetConfigOption(ctx context.Context, sessionID, configID, value string) error {
	return c.call(ctx, "session/set_config_option", map[string]any{
		"sessionId": sessionID,
		"configId":  configID,
		"value":     value,
	}, nil)
}

// Cancel sends a session/cancel notification to stop the running prompt turn.
func (c *Client) Cancel(sessionID string) error {
	return c.notify("session/cancel", map[string]any{"sessionId": sessionID})
}

// Prompt sends one text user turn and waits for it to complete.
func (c *Client) Prompt(ctx context.Context, sessionID, text string) (PromptResult, error) {
	return c.PromptBlocks(ctx, sessionID, []PromptBlock{{Type: "text", Text: text}})
}

// PromptBlocks sends a multimodal prompt (text, images, resources) and waits
// for it to complete while streaming updates to OnUpdate. Cancelling ctx sends
// session/cancel and waits briefly for the server to settle.
func (c *Client) PromptBlocks(ctx context.Context, sessionID string, blocks []PromptBlock) (PromptResult, error) {
	stopCancel := context.AfterFunc(ctx, func() {
		_ = c.Cancel(sessionID)
	})
	defer stopCancel()

	params := map[string]any{
		"sessionId": sessionID,
		"prompt":    blocks,
	}
	var out PromptResult
	err := c.call(ctx, "session/prompt", params, &out)
	return out, err
}

// Close shuts down the ACP subprocess cleanly.
func (c *Client) Close() error {
	c.closeOnce.Do(func() {
		c.terms.closeAll()
		c.cancel()
		c.writeMu.Lock()
		_ = c.stdin.Close()
		c.writeMu.Unlock()
		select {
		case <-c.waitDone:
		case <-time.After(2 * time.Second):
			if c.cmd.Process != nil {
				_ = c.cmd.Process.Kill()
			}
			<-c.waitDone
		}
		<-c.done
	})
	return c.waitErr
}

func (c *Client) call(ctx context.Context, method string, params any, out any) error {
	id := c.nextID.Add(1)
	key := strconv.FormatInt(id, 10)
	ch := make(chan rpcResponse, 1)

	c.pendMu.Lock()
	if c.closed {
		err := c.readErr
		c.pendMu.Unlock()
		if err == nil {
			err = io.EOF
		}
		return fmt.Errorf("acp %s: connection closed: %w", method, err)
	}
	c.pending[key] = ch
	c.pendMu.Unlock()

	req := map[string]any{
		"jsonrpc": "2.0",
		"id":      id,
		"method":  method,
		"params":  params,
	}
	if err := c.writeJSON(req); err != nil {
		c.pendMu.Lock()
		delete(c.pending, key)
		c.pendMu.Unlock()
		return fmt.Errorf("acp %s: write: %w", method, err)
	}

	select {
	case resp := <-ch:
		if resp.Err != nil {
			return resp.Err
		}
		if out != nil && len(resp.Result) > 0 && string(resp.Result) != "null" {
			if err := json.Unmarshal(resp.Result, out); err != nil {
				return fmt.Errorf("acp %s: decode result: %w", method, err)
			}
		}
		return nil
	case <-ctx.Done():
		// Give a cancelled prompt a brief window to finish with stopReason="cancelled".
		if method == "session/prompt" {
			select {
			case resp := <-ch:
				if resp.Err == nil && out != nil && len(resp.Result) > 0 {
					_ = json.Unmarshal(resp.Result, out)
				}
			case <-time.After(2 * time.Second):
			}
		}
		c.pendMu.Lock()
		delete(c.pending, key)
		c.pendMu.Unlock()
		return ctx.Err()
	}
}

func (c *Client) notify(method string, params any) error {
	return c.writeJSON(map[string]any{
		"jsonrpc": "2.0",
		"method":  method,
		"params":  params,
	})
}

func (c *Client) writeJSON(v any) error {
	raw, err := json.Marshal(v)
	if err != nil {
		return err
	}
	raw = append(raw, '\n')
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	_, err = c.stdin.Write(raw)
	return err
}

func (c *Client) readStderr(r io.Reader) {
	br := bufio.NewReader(r)
	for {
		line, err := br.ReadString('\n')
		if s := strings.TrimRight(line, "\r\n"); s != "" && c.cfg.OnStderr != nil {
			c.cfg.OnStderr(s)
		}
		if err != nil {
			return
		}
	}
}

func (c *Client) readLoop(r io.Reader) {
	defer func() {
		c.pendMu.Lock()
		c.closed = true
		err := c.readErr
		if err == nil {
			err = io.EOF
		}
		for k, ch := range c.pending {
			ch <- rpcResponse{Err: err}
			delete(c.pending, k)
		}
		c.pendMu.Unlock()
		close(c.done)
	}()

	br := bufio.NewReaderSize(r, 1<<20)
	for {
		line, err := br.ReadBytes('\n')
		line = bytes.TrimSpace(line)
		if len(line) > 0 {
			c.handleLine(line)
		}
		if err != nil {
			if err != io.EOF {
				c.pendMu.Lock()
				c.readErr = err
				c.pendMu.Unlock()
			}
			return
		}
	}
}

func normalizeID(raw json.RawMessage) string {
	s := strings.TrimSpace(string(raw))
	if len(s) >= 2 && s[0] == '"' && s[len(s)-1] == '"' {
		var unq string
		if json.Unmarshal(raw, &unq) == nil {
			return unq
		}
	}
	return s
}

func (c *Client) handleLine(line []byte) {
	var env rpcEnvelope
	if err := json.Unmarshal(line, &env); err != nil || (env.JSONRPC == "" && env.Method == "" && len(env.ID) == 0) {
		return
	}
	hasID := len(bytes.TrimSpace(env.ID)) > 0 && string(bytes.TrimSpace(env.ID)) != "null"
	switch {
	case env.Method != "" && hasID:
		// Server → Client request (e.g. session/request_permission).
		go c.handleServerRequest(env.ID, env.Method, env.Params)
	case env.Method != "":
		// Server → Client notification (e.g. session/update).
		if env.Method == "session/update" {
			c.handlerMu.RLock()
			onUpd := c.cfg.OnUpdate
			c.handlerMu.RUnlock()
			if onUpd != nil {
				var p struct {
					SessionID string `json:"sessionId"`
					Update    Update `json:"update"`
				}
				if json.Unmarshal(env.Params, &p) == nil {
					onUpd(p.Update)
				}
			}
		}
	case hasID:
		// Response to one of our pending client → server requests.
		key := normalizeID(env.ID)
		c.pendMu.Lock()
		ch := c.pending[key]
		delete(c.pending, key)
		c.pendMu.Unlock()
		if ch != nil {
			if env.Error != nil {
				ch <- rpcResponse{Err: env.Error}
			} else {
				ch <- rpcResponse{Result: env.Result}
			}
		}
	}
}

func (c *Client) handleServerRequest(rawID json.RawMessage, method string, params json.RawMessage) {
	if c.handleClientToolRequest(rawID, method, params) {
		return
	}
	if method != "session/request_permission" {
		_ = c.writeJSON(map[string]any{
			"jsonrpc": "2.0",
			"id":      rawID,
			"error":   map[string]any{"code": -32601, "message": "method not supported: " + method},
		})
		return
	}
	var req PermissionRequest
	if err := json.Unmarshal(params, &req); err != nil {
		_ = c.writeJSON(map[string]any{
			"jsonrpc": "2.0",
			"id":      rawID,
			"result":  map[string]any{"outcome": map[string]any{"outcome": "cancelled"}},
		})
		return
	}
	c.handlerMu.RLock()
	onPerm := c.cfg.OnPermission
	c.handlerMu.RUnlock()
	var dec PermissionDecision
	if onPerm != nil {
		dec = onPerm(c.life, req)
	} else {
		dec = PermissionDecision{Allow: false}
	}
	var outcome map[string]any
	if dec.Cancel || c.life.Err() != nil {
		outcome = map[string]any{"outcome": "cancelled"}
	} else {
		optID := dec.OptionID
		if optID == "" {
			optID = PickOption(req.Options, dec.Allow)
		}
		if optID == "" {
			outcome = map[string]any{"outcome": "cancelled"}
		} else {
			outcome = map[string]any{"outcome": "selected", "optionId": optID}
		}
	}
	_ = c.writeJSON(map[string]any{
		"jsonrpc": "2.0",
		"id":      rawID,
		"result":  map[string]any{"outcome": outcome},
	})
}
