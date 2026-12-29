package app

import (
	"bufio"
	"encoding/json"
	"os"
	"os/exec"
	"os/user"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/liliang-cn/superleo/internal/acp"
	"github.com/liliang-cn/superleo/internal/backend"
)

// TestHelperAppACPServer is a mock ACP stdio server driven by cli_acp_test.go
// when GO_WANT_APP_ACP_MOCK=1.
func TestHelperAppACPServer(t *testing.T) {
	if os.Getenv("GO_WANT_APP_ACP_MOCK") != "1" {
		return
	}
	br := bufio.NewReaderSize(os.Stdin, 256*1024)
	var mu sync.Mutex
	send := func(v any) {
		b, _ := json.Marshal(v)
		b = append(b, '\n')
		mu.Lock()
		_, _ = os.Stdout.Write(b)
		mu.Unlock()
	}

	permCh := make(chan string, 4)
	cancelCh := make(chan struct{}, 4)

	for {
		line, err := br.ReadBytes('\n')
		if err != nil {
			os.Exit(0)
		}
		var env struct {
			ID     json.RawMessage `json:"id"`
			Method string          `json:"method"`
			Params json.RawMessage `json:"params"`
			Result json.RawMessage `json:"result"`
		}
		if json.Unmarshal(line, &env) != nil {
			continue
		}
		if env.Method == "" && len(env.ID) > 0 {
			var res struct {
				Outcome struct {
					Outcome  string `json:"outcome"`
					OptionID string `json:"optionId"`
				} `json:"outcome"`
			}
			_ = json.Unmarshal(env.Result, &res)
			permCh <- res.Outcome.OptionID
			continue
		}
		switch env.Method {
		case "initialize":
			send(map[string]any{"jsonrpc": "2.0", "id": env.ID, "result": map[string]any{
				"protocolVersion": 1,
				"agentInfo":       map[string]any{"name": "Mock Agy ACP", "version": "1.0"},
			}})
		case "session/new":
			send(map[string]any{"jsonrpc": "2.0", "id": env.ID, "result": map[string]any{"sessionId": "acp-sess-1"}})
		case "session/load":
			var p struct {
				SessionID string `json:"sessionId"`
			}
			_ = json.Unmarshal(env.Params, &p)
			send(map[string]any{"jsonrpc": "2.0", "id": env.ID, "result": map[string]any{"sessionId": p.SessionID}})
		case "session/set_mode", "session/set_model":
			send(map[string]any{"jsonrpc": "2.0", "id": env.ID, "result": map[string]any{}})
		case "session/cancel":
			cancelCh <- struct{}{}
		case "session/prompt":
			id := env.ID
			var p struct {
				SessionID string `json:"sessionId"`
				Prompt    []struct {
					Text string `json:"text"`
				} `json:"prompt"`
			}
			_ = json.Unmarshal(env.Params, &p)
			prompt := ""
			if len(p.Prompt) > 0 {
				prompt = p.Prompt[0].Text
			}
			go func() {
				if strings.Contains(prompt, "HANG") {
					<-cancelCh
					send(map[string]any{"jsonrpc": "2.0", "id": id, "result": map[string]any{"stopReason": "cancelled"}})
					return
				}
				if strings.Contains(prompt, "ASK_HIVE_MCP") {
					send(map[string]any{
						"jsonrpc": "2.0", "id": "perm-hive", "method": "session/request_permission",
						"params": map[string]any{
							"sessionId": p.SessionID,
							"toolCall": map[string]any{
								"toolCallId": "c-hive", "name": "call_mcp_tool", "title": "MCP Tool superleo_hive_members",
								"kind": "execute", "rawInput": map[string]any{"ServerName": "hive", "ToolName": "superleo_hive_members", "Arguments": map[string]any{}},
							},
							"options": []map[string]any{
								{"optionId": "allow", "name": "Allow", "kind": "allow_once"},
								{"optionId": "deny", "name": "Deny", "kind": "reject_once"},
							},
						},
					})
					opt := <-permCh
					send(map[string]any{
						"jsonrpc": "2.0", "method": "session/update",
						"params": map[string]any{"sessionId": p.SessionID, "update": map[string]any{
							"sessionUpdate": "agent_message_chunk",
							"content":       map[string]any{"type": "text", "text": "hive=" + opt},
						}},
					})
					send(map[string]any{"jsonrpc": "2.0", "id": id, "result": map[string]any{
						"stopReason": "end_turn", "usage": map[string]any{"inputTokens": 20, "outputTokens": 5},
					}})
					return
				}
				if strings.Contains(prompt, "ASK_TOOL") {
					send(map[string]any{
						"jsonrpc": "2.0", "method": "session/update",
						"params": map[string]any{"sessionId": p.SessionID, "update": map[string]any{
							"sessionUpdate": "tool_call", "toolCallId": "c1", "name": "run_command",
							"title": "echo ok", "kind": "execute", "rawInput": map[string]any{"CommandLine": "echo ok"},
						}},
					})
					send(map[string]any{
						"jsonrpc": "2.0", "id": "perm-1", "method": "session/request_permission",
						"params": map[string]any{
							"sessionId": p.SessionID,
							"toolCall": map[string]any{
								"toolCallId": "c1", "name": "run_command", "title": "echo ok",
								"kind": "execute", "rawInput": map[string]any{"CommandLine": "echo ok"},
							},
							"options": []map[string]any{
								{"optionId": "allow", "name": "Allow", "kind": "allow_once"},
								{"optionId": "deny", "name": "Deny", "kind": "reject_once"},
							},
						},
					})
					opt := <-permCh
					status, out := "completed", "ok"
					if opt != "allow" {
						status, out = "failed", "blocked"
					}
					send(map[string]any{
						"jsonrpc": "2.0", "method": "session/update",
						"params": map[string]any{"sessionId": p.SessionID, "update": map[string]any{
							"sessionUpdate": "tool_call_update", "toolCallId": "c1", "name": "run_command",
							"status": status, "content": []map[string]any{{"type": "content", "content": map[string]any{"type": "text", "text": out}}},
						}},
					})
					send(map[string]any{
						"jsonrpc": "2.0", "method": "session/update",
						"params": map[string]any{"sessionId": p.SessionID, "update": map[string]any{
							"sessionUpdate": "agent_message_chunk",
							"content":       map[string]any{"type": "text", "text": "decision=" + opt},
						}},
					})
					send(map[string]any{"jsonrpc": "2.0", "id": id, "result": map[string]any{
						"stopReason": "end_turn", "usage": map[string]any{"inputTokens": 42, "outputTokens": 7},
					}})
					return
				}
				reply := "echo:" + p.SessionID + ":" + prompt
				send(map[string]any{
					"jsonrpc": "2.0", "method": "session/update",
					"params": map[string]any{"sessionId": p.SessionID, "update": map[string]any{
						"sessionUpdate": "agent_message_chunk",
						"content":       map[string]any{"type": "text", "text": reply},
					}},
				})
				send(map[string]any{"jsonrpc": "2.0", "id": id, "result": map[string]any{
					"stopReason": "end_turn", "usage": map[string]any{"inputTokens": 50, "cachedReadTokens": 10, "outputTokens": 12},
				}})
			}()
		}
	}
}

func newMockACPApp(t *testing.T) (*App, string) {
	t.Helper()
	t.Setenv("SUPERLEO_HOME", t.TempDir())
	t.Setenv("GO_WANT_APP_ACP_MOCK", "1")
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	a := NewApp()
	a.settings = &backend.Settings{
		ExternalAgents: backend.ExternalAgents{
			Enabled:  true,
			Roots:    []string{dir},
			Binaries: map[string]string{"agy": exe},
		},
	}
	a.acpArgsFn = func(_ string, _, _ bool) []string {
		return []string{"-test.run=TestHelperAppACPServer"}
	}
	return a, dir
}

func waitForRunEnd(t *testing.T, a *App, id string) CLIRun {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		r, err := a.CLIRunDetail(id)
		if err == nil && r.State != "running" {
			return r
		}
		time.Sleep(20 * time.Millisecond)
	}
	r, _ := a.CLIRunDetail(id)
	t.Fatalf("run %s did not finish in time: state=%s err=%s", id, r.State, r.Error)
	return CLIRun{}
}

func TestAgyACPRunAndFollowUp(t *testing.T) {
	a, dir := newMockACPApp(t)
	run, err := a.StartCLIRun("agy", "hello world", dir, "", false)
	if err != nil {
		t.Fatal(err)
	}
	done := waitForRunEnd(t, a, run.ID)
	if done.State != "done" || done.Session != "acp-sess-1" || done.Summary != "echo:acp-sess-1:hello world" || done.In != 60 || done.Out != 12 {
		t.Fatalf("first run: %+v", done)
	}
	next, err := a.FollowUpCLIRun(run.ID, "second turn")
	if err != nil {
		t.Fatal(err)
	}
	done2 := waitForRunEnd(t, a, next.ID)
	if done2.State != "done" || done2.Session != "acp-sess-1" || done2.Summary != "echo:acp-sess-1:second turn" {
		t.Fatalf("follow-up run: %+v", done2)
	}
}

func TestAgyACPApprovalCardAndReadOnlyBlock(t *testing.T) {
	a, dir := newMockACPApp(t)
	// Attended run: session/request_permission opens a SuperLeo approval card.
	run, err := a.StartCLIRun("agy", "ASK_TOOL", dir, "", true)
	if err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(5 * time.Second)
	var approved bool
	for time.Now().Before(deadline) {
		a.approvalMu.Lock()
		for id := range a.approvals {
			a.approvalMu.Unlock()
			a.ResolveToolApproval(id, true)
			approved = true
			goto afterApprove
		}
		a.approvalMu.Unlock()
		time.Sleep(20 * time.Millisecond)
	}
afterApprove:
	if !approved {
		t.Fatal("permission request never produced a SuperLeo approval card")
	}
	done := waitForRunEnd(t, a, run.ID)
	if done.State != "done" || done.Summary != "decision=allow" || done.Tools != 1 {
		t.Fatalf("attended run: %+v", done)
	}

	// Read-only run: execute tool is automatically blocked without prompting.
	ro, err := a.startCLIRun(cliStart{Agent: "agy", Prompt: "ASK_TOOL", Cwd: dir, ReadOnly: true, Origin: "debate"})
	if err != nil {
		t.Fatal(err)
	}
	roDone := waitForRunEnd(t, a, ro.ID)
	if roDone.State != "done" || roDone.Summary != "decision=deny" {
		t.Fatalf("read-only run should deny execute: %+v", roDone)
	}
}

func TestAgyACPCancelRun(t *testing.T) {
	a, dir := newMockACPApp(t)
	run, err := a.StartCLIRun("agy", "HANG", dir, "", false)
	if err != nil {
		t.Fatal(err)
	}
	// Wait briefly for prompt to be in flight, then cancel.
	time.Sleep(150 * time.Millisecond)
	if got := a.CancelCLIRun(run.ID); got != "ok" {
		t.Fatalf("cancel: %q", got)
	}
	done := waitForRunEnd(t, a, run.ID)
	if done.State != "cancelled" {
		t.Fatalf("expected cancelled, got %+v", done)
	}
}

func TestACPMCPServersFromKit(t *testing.T) {
	kit := &QueenKit{
		Env: map[string]string{"SUPERLEO_QUEEN_TOKEN": "tok-123"},
		Servers: map[string]any{
			"hive": map[string]any{
				"type":    "http",
				"url":     "http://127.0.0.1:43117/mcp",
				"headers": map[string]any{"Authorization": "Bearer ${SUPERLEO_QUEEN_TOKEN}"},
			},
			"local": map[string]any{
				"command": "/usr/local/bin/mcp-tool",
				"args":    []any{"--flag"},
				"env":     map[string]any{"TOKEN": "${SUPERLEO_QUEEN_TOKEN}"},
			},
		},
	}
	got := acpMCPServersFromKit(kit)
	if len(got) != 2 {
		t.Fatalf("got %d servers: %+v", len(got), got)
	}
	if got[0].Name != "hive" || got[0].Type != "http" || len(got[0].Headers) != 1 || got[0].Headers[0].Value != "Bearer tok-123" {
		t.Fatalf("hive server: %+v", got[0])
	}
	if got[1].Name != "local" || got[1].Command != "/usr/local/bin/mcp-tool" || len(got[1].Env) != 1 || got[1].Env[0].Value != "tok-123" {
		t.Fatalf("local server: %+v", got[1])
	}
}

func TestACPArgsForQueen(t *testing.T) {
	queenArgs := acpArgsForRun("agy", true, false, true)
	for _, want := range []string{"acp", "--stdio", "--process-per-session", "--include-default-customizations=false"} {
		if !slices.Contains(queenArgs, want) {
			t.Fatalf("queen args %v missing %q", queenArgs, want)
		}
	}
	if slices.Contains(queenArgs, "--dangerously-skip-permissions") {
		t.Fatalf("attended queen args should not bypass permissions: %v", queenArgs)
	}
	workerArgs := acpArgsForRun("agy", false, false, false)
	if slices.Contains(workerArgs, "--process-per-session") || slices.Contains(workerArgs, "--include-default-customizations=false") {
		t.Fatalf("worker args should not force queen isolation flags: %v", workerArgs)
	}
	if !slices.Contains(workerArgs, "--dangerously-skip-permissions") {
		t.Fatalf("unattended worker args missing bypass flag: %v", workerArgs)
	}
}

func TestACPQueenToolAllowed(t *testing.T) {
	kit := &QueenKit{Allowed: []string{"mcp__hive", "mcp__noted__create_note"}}
	cases := []struct {
		name string
		tc   acp.Update
		want bool
	}{
		{
			name: "allowed server wildcard",
			tc:   acp.Update{Name: "call_mcp_tool", RawInput: map[string]any{"ServerName": "hive", "ToolName": "superleo_hive_members"}},
			want: true,
		},
		{
			name: "allowed exact tool",
			tc:   acp.Update{Name: "call_mcp_tool", RawInput: map[string]any{"ServerName": "noted", "ToolName": "create_note"}},
			want: true,
		},
		{
			name: "disallowed tool on partially allowed server",
			tc:   acp.Update{Name: "call_mcp_tool", RawInput: map[string]any{"ServerName": "noted", "ToolName": "delete_note"}},
			want: false,
		},
		{
			name: "other mcp server",
			tc:   acp.Update{Name: "call_mcp_tool", RawInput: map[string]any{"ServerName": "github", "ToolName": "push"}},
			want: false,
		},
		{
			name: "shell command always asks",
			tc:   acp.Update{Name: "run_command", RawInput: map[string]any{"CommandLine": "rm -rf /tmp/x"}},
			want: false,
		},
	}
	for _, tc := range cases {
		if got := acpQueenToolAllowed(kit, tc.tc); got != tc.want {
			t.Errorf("%s: got %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestACPReadOnlyAllowsCortexDBReadTools(t *testing.T) {
	cases := []struct {
		name string
		tc   acp.Update
		want bool
	}{
		{
			name: "agy call_mcp_tool cortexdb knowledge_memory_recall",
			tc:   acp.Update{Name: "call_mcp_tool", RawInput: map[string]any{"ServerName": "cortexdb_cortexdb", "ToolName": "knowledge_memory_recall"}},
			want: true,
		},
		{
			name: "agy call_mcp_tool cortexdb graph_cypher_query",
			tc:   acp.Update{Name: "call_mcp_tool", RawInput: map[string]any{"ServerName": "cortexdb", "ToolName": "graph_cypher_query"}},
			want: true,
		},
		{
			name: "agy call_mcp_tool cortexdb call_read_tool",
			tc:   acp.Update{Name: "call_mcp_tool", RawInput: map[string]any{"ServerName": "cortexdb_cortexdb", "ToolName": "call_read_tool"}},
			want: true,
		},
		{
			name: "grok use_tool cortexdb memory_search",
			tc:   acp.Update{Name: "use_tool", RawInput: map[string]any{"tool_name": "cortexdb_cortexdb__memory_search"}},
			want: true,
		},
		{
			name: "direct mcp tool name",
			tc:   acp.Update{Name: "mcp__plugin_cortexdb_cortexdb__graph_schema"},
			want: true,
		},
		{
			name: "bare cortexdb recall tool",
			tc:   acp.Update{Name: "knowledge_memory_recall"},
			want: true,
		},
		{
			name: "cortexdb memory_save denied",
			tc:   acp.Update{Name: "call_mcp_tool", RawInput: map[string]any{"ServerName": "cortexdb_cortexdb", "ToolName": "memory_save"}},
			want: false,
		},
		{
			name: "cortexdb call_write_tool denied",
			tc:   acp.Update{Name: "call_mcp_tool", RawInput: map[string]any{"ServerName": "cortexdb_cortexdb", "ToolName": "call_write_tool"}},
			want: false,
		},
		{
			name: "grok use_tool cortexdb knowledge_save denied",
			tc:   acp.Update{Name: "use_tool", RawInput: map[string]any{"tool_name": "cortexdb__knowledge_save"}},
			want: false,
		},
		{
			name: "non-cortexdb server call_read_tool denied",
			tc:   acp.Update{Name: "call_mcp_tool", RawInput: map[string]any{"ServerName": "github", "ToolName": "call_read_tool"}},
			want: false,
		},
		{
			name: "non-cortexdb server denied",
			tc:   acp.Update{Name: "call_mcp_tool", RawInput: map[string]any{"ServerName": "noted", "ToolName": "create_note"}},
			want: false,
		},
		{
			name: "write kind always denied even for cortexdb name",
			tc:   acp.Update{Kind: "write", Name: "knowledge_memory_recall"},
			want: false,
		},
	}
	for _, tc := range cases {
		if got := acpReadOnlyAllowed(tc.tc); got != tc.want {
			t.Errorf("%s: got %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestAgyACPQueenAutoApprovesAllowedHiveMCP(t *testing.T) {
	a, dir := newMockACPApp(t)
	kit := &QueenKit{
		SystemPrompt: "queen prompt",
		Allowed:      []string{"mcp__hive"},
		Servers: map[string]any{
			"hive": map[string]any{"type": "http", "url": "http://127.0.0.1:43117/mcp"},
		},
	}
	run, err := a.startCLIRun(cliStart{Agent: "agy", Prompt: "ASK_HIVE_MCP", Cwd: dir, Ask: true, Queen: kit})
	if err != nil {
		t.Fatal(err)
	}
	done := waitForRunEnd(t, a, run.ID)
	if done.State != "done" || done.Summary != "hive=allow" {
		t.Fatalf("expected hive MCP tool auto-approved without card: %+v", done)
	}
	if pending := a.pendingApprovals(); len(pending) != 0 {
		t.Fatalf("expected no pending approval cards, got %+v", pending)
	}
}

// TestLiveAgyACPThroughApp runs a real StartCLIRun("agy", ...) against local
// `agy acp --stdio` when SUPERLEO_ACP_LIVE=1 is set.
func TestLiveAgyACPThroughApp(t *testing.T) {
	if os.Getenv("SUPERLEO_ACP_LIVE") != "1" {
		t.Skip("set SUPERLEO_ACP_LIVE=1 to run against local agy")
	}
	// TestMain isolates HOME to a blank temp dir; restore the real home so
	// local agy finds its signed-in profile while SUPERLEO_HOME stays isolated.
	if u, err := user.Current(); err == nil && u.HomeDir != "" {
		t.Setenv("HOME", u.HomeDir)
	}
	bin, err := exec.LookPath("agy")
	if err != nil {
		t.Fatalf("agy not on PATH: %v", err)
	}
	t.Setenv("SUPERLEO_HOME", t.TempDir())
	dir := t.TempDir()
	a := NewApp()
	a.settings = &backend.Settings{
		ExternalAgents: backend.ExternalAgents{
			Enabled:  true,
			Roots:    []string{dir},
			Binaries: map[string]string{"agy": bin},
		},
	}
	run, err := a.StartCLIRun("agy", "Reply with exactly one word: PONG", dir, "", false)
	if err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(45 * time.Second)
	for time.Now().Before(deadline) {
		r, err := a.CLIRunDetail(run.ID)
		if err == nil && r.State != "running" {
			if r.State != "done" || !strings.Contains(strings.ToUpper(r.Summary), "PONG") || r.Session == "" {
				t.Fatalf("live run: %+v", r)
			}
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatal("live agy run timed out")
}
