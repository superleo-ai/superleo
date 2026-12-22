package acp

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"sync"
	"testing"
	"time"
)

// TestHelperACPServer acts as a mock ACP stdio server when GO_WANT_ACP_MOCK=1.
func TestHelperACPServer(t *testing.T) {
	if os.Getenv("GO_WANT_ACP_MOCK") != "1" {
		return
	}
	mode := os.Getenv("GO_ACP_MOCK_MODE")
	br := bufio.NewReaderSize(os.Stdin, 256*1024)
	var writeMu sync.Mutex
	send := func(v any) {
		b, _ := json.Marshal(v)
		b = append(b, '\n')
		writeMu.Lock()
		_, _ = os.Stdout.Write(b)
		writeMu.Unlock()
	}

	var (
		permCh   = make(chan map[string]any, 4)
		cancelCh = make(chan string, 4)
	)

	for {
		line, err := br.ReadBytes('\n')
		if err != nil {
			os.Exit(0)
		}
		var env rpcEnvelope
		if json.Unmarshal(line, &env) != nil {
			continue
		}
		if env.Method == "" && len(env.ID) > 0 {
			var res map[string]any
			_ = json.Unmarshal(env.Result, &res)
			permCh <- res
			continue
		}
		switch env.Method {
		case "initialize":
			send(map[string]any{
				"jsonrpc": "2.0",
				"id":      env.ID,
				"result": map[string]any{
					"protocolVersion": 1,
					"agentInfo":       map[string]any{"name": "Mock ACP", "version": "0.1"},
					"agentCapabilities": map[string]any{
						"loadSession":     true,
						"mcpCapabilities": map[string]any{"http": true},
					},
				},
			})
		case "session/new", "session/load":
			var p map[string]any
			_ = json.Unmarshal(env.Params, &p)
			sid, _ := p["sessionId"].(string)
			if sid == "" {
				sid = "sess-mock-1"
			}
			if mode == "require-meta-append" {
				meta, _ := p["_meta"].(map[string]any)
				ag, _ := meta["antigravity"].(map[string]any)
				sp, _ := ag["systemPrompt"].(map[string]any)
				if got, _ := sp["append"].(string); got != "queen prompt" {
					send(map[string]any{
						"jsonrpc": "2.0",
						"id":      env.ID,
						"error":   map[string]any{"code": -32602, "message": fmt.Sprintf("missing _meta.antigravity.systemPrompt.append: %v", p["_meta"])},
					})
					continue
				}
			}
			res := map[string]any{
				"modes": map[string]any{"currentModeId": "default"},
			}
			// Simulate spec-compliant session/load omitting sessionId when mode=omit-load-id.
			if env.Method == "session/new" || mode != "omit-load-id" {
				res["sessionId"] = sid
			}
			send(map[string]any{
				"jsonrpc": "2.0",
				"id":      env.ID,
				"result":  res,
			})
		case "session/set_mode", "session/set_model", "session/set_config_option":
			send(map[string]any{"jsonrpc": "2.0", "id": env.ID, "result": map[string]any{}})
		case "session/cancel":
			var p struct {
				SessionID string `json:"sessionId"`
			}
			_ = json.Unmarshal(env.Params, &p)
			cancelCh <- p.SessionID
		case "session/prompt":
			id := env.ID
			var p struct {
				SessionID string        `json:"sessionId"`
				Prompt    []PromptBlock `json:"prompt"`
			}
			_ = json.Unmarshal(env.Params, &p)
			go func() {
				switch mode {
				case "cancel":
					<-cancelCh
					send(map[string]any{"jsonrpc": "2.0", "id": id, "result": map[string]any{"stopReason": "cancelled"}})
				case "big":
					big := strings.Repeat("A", 140*1024)
					send(map[string]any{
						"jsonrpc": "2.0",
						"method":  "session/update",
						"params": map[string]any{
							"sessionId": p.SessionID,
							"update": map[string]any{
								"sessionUpdate": "agent_message_chunk",
								"content":       map[string]any{"type": "text", "text": big},
							},
						},
					})
					send(map[string]any{"jsonrpc": "2.0", "id": id, "result": map[string]any{"stopReason": "end_turn"}})
				default:
					send(map[string]any{
						"jsonrpc": "2.0",
						"method":  "session/update",
						"params": map[string]any{
							"sessionId": p.SessionID,
							"update": map[string]any{
								"sessionUpdate": "tool_call",
								"toolCallId":    "call_1",
								"name":          "run_command",
								"title":         "echo hi",
								"kind":          "execute",
								"status":        "in_progress",
								"rawInput":      map[string]any{"CommandLine": "echo hi"},
							},
						},
					})
					// Ask client permission using a string JSON-RPC ID like agy acp does.
					send(map[string]any{
						"jsonrpc": "2.0",
						"id":      "1",
						"method":  "session/request_permission",
						"params": map[string]any{
							"sessionId": p.SessionID,
							"toolCall": map[string]any{
								"toolCallId": "call_1",
								"name":       "run_command",
								"title":      "echo hi",
								"rawInput":   map[string]any{"CommandLine": "echo hi"},
							},
							"options": []map[string]any{
								{"optionId": "allow", "name": "Allow", "kind": "allow_once"},
								{"optionId": "deny", "name": "Deny", "kind": "reject_once"},
							},
						},
					})
					ans := <-permCh
					outMap, _ := ans["outcome"].(map[string]any)
					opt, _ := outMap["optionId"].(string)
					status := "completed"
					text := "hi"
					if opt != "allow" {
						status = "failed"
						text = "denied"
					}
					send(map[string]any{
						"jsonrpc": "2.0",
						"method":  "session/update",
						"params": map[string]any{
							"sessionId": p.SessionID,
							"update": map[string]any{
								"sessionUpdate": "tool_call_update",
								"toolCallId":    "call_1",
								"name":          "run_command",
								"status":        status,
								"content": []map[string]any{
									{"type": "content", "content": map[string]any{"type": "text", "text": text}},
								},
							},
						},
					})
					send(map[string]any{
						"jsonrpc": "2.0",
						"method":  "session/update",
						"params": map[string]any{
							"sessionId": p.SessionID,
							"update": map[string]any{
								"sessionUpdate": "agent_message_chunk",
								"content":       map[string]any{"type": "text", "text": "result:" + opt},
							},
						},
					})
					send(map[string]any{
						"jsonrpc": "2.0",
						"id":      id,
						"result": map[string]any{
							"stopReason": "end_turn",
							"usage": map[string]any{
								"inputTokens":      100,
								"outputTokens":     25,
								"cachedReadTokens": 50,
								"thoughtTokens":    5,
							},
						},
					})
				}
			}()
		}
	}
}

func startMockClient(t *testing.T, mode string, onUpdate func(Update), onPerm func(context.Context, PermissionRequest) PermissionDecision) *Client {
	t.Helper()
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	c, err := Start(context.Background(), Config{
		Binary:       exe,
		Args:         []string{"-test.run=TestHelperACPServer"},
		Env:          []string{"GO_WANT_ACP_MOCK=1", "GO_ACP_MOCK_MODE=" + mode},
		OnUpdate:     onUpdate,
		OnPermission: onPerm,
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = c.Close() })
	return c
}

func TestACPClientRoundTripAndPermissions(t *testing.T) {
	var (
		mu      sync.Mutex
		updates []Update
		permReq PermissionRequest
	)
	c := startMockClient(t, "",
		func(u Update) {
			mu.Lock()
			updates = append(updates, u)
			mu.Unlock()
		},
		func(_ context.Context, req PermissionRequest) PermissionDecision {
			mu.Lock()
			permReq = req
			mu.Unlock()
			return PermissionDecision{Allow: true}
		},
	)

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	initRes, err := c.Initialize(ctx)
	if err != nil || initRes.ProtocolVersion != 1 || initRes.AgentInfo.Name != "Mock ACP" {
		t.Fatalf("initialize: %+v, %v", initRes, err)
	}
	sess, err := c.NewSession(ctx, NewSessionParams{
		Cwd:                t.TempDir(),
		MCPServers:         []MCPServer{{Type: "http", Name: "hive", URL: "http://127.0.0.1:1/mcp"}},
		AppendSystemPrompt: "be concise",
	})
	if err != nil || sess.SessionID != "sess-mock-1" {
		t.Fatalf("new session: %+v, %v", sess, err)
	}
	if err := c.SetMode(ctx, sess.SessionID, "plan"); err != nil {
		t.Fatalf("set mode: %v", err)
	}
	if err := c.SetModel(ctx, sess.SessionID, "gemini-4-neon-low"); err != nil {
		t.Fatalf("set model: %v", err)
	}
	res, err := c.Prompt(ctx, sess.SessionID, "run echo hi")
	if err != nil {
		t.Fatalf("prompt: %v", err)
	}
	if res.StopReason != "end_turn" || res.Usage.InputTokens != 100 || res.Usage.OutputTokens != 25 {
		t.Fatalf("prompt result: %+v", res)
	}

	mu.Lock()
	defer mu.Unlock()
	if permReq.ToolCall.Name != "run_command" {
		t.Fatalf("permission request missing tool name: %+v", permReq)
	}
	var gotChunk, gotOut string
	for _, u := range updates {
		if u.SessionUpdate == "agent_message_chunk" {
			gotChunk += u.ChunkText()
		}
		if u.SessionUpdate == "tool_call_update" && u.Status == "completed" {
			gotOut = u.OutputText()
		}
	}
	if gotChunk != "result:allow" || gotOut != "hi" {
		t.Fatalf("chunk=%q out=%q", gotChunk, gotOut)
	}
}

func TestACPClientCancelSendsNotification(t *testing.T) {
	c := startMockClient(t, "cancel", nil, nil)
	ctx := context.Background()
	if _, err := c.Initialize(ctx); err != nil {
		t.Fatal(err)
	}
	sess, err := c.NewSession(ctx, NewSessionParams{Cwd: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	pctx, cancel := context.WithTimeout(ctx, 150*time.Millisecond)
	defer cancel()
	_, err = c.Prompt(pctx, sess.SessionID, "hang")
	if err == nil {
		t.Fatal("expected context cancellation error")
	}
}

func TestACPClientHandlesLargeFrames(t *testing.T) {
	var got strings.Builder
	c := startMockClient(t, "big", func(u Update) {
		if u.SessionUpdate == "agent_message_chunk" {
			got.WriteString(u.ChunkText())
		}
	}, nil)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if _, err := c.Initialize(ctx); err != nil {
		t.Fatal(err)
	}
	sess, err := c.NewSession(ctx, NewSessionParams{Cwd: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.Prompt(ctx, sess.SessionID, "big"); err != nil {
		t.Fatal(err)
	}
	if got.Len() != 140*1024 {
		t.Fatalf("got %d bytes, want %d", got.Len(), 140*1024)
	}
}

func TestACPClientSystemPromptNestedUnderAntigravityMeta(t *testing.T) {
	c := startMockClient(t, "require-meta-append", nil, nil)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if _, err := c.Initialize(ctx); err != nil {
		t.Fatal(err)
	}
	sess, err := c.NewSession(ctx, NewSessionParams{
		Cwd:                t.TempDir(),
		AppendSystemPrompt: "queen prompt",
	})
	if err != nil {
		t.Fatalf("NewSession: %v", err)
	}
	if _, err := c.LoadSession(ctx, LoadSessionParams{
		SessionID:          sess.SessionID,
		Cwd:                t.TempDir(),
		AppendSystemPrompt: "queen prompt",
	}); err != nil {
		t.Fatalf("LoadSession: %v", err)
	}
}

// TestLiveAgyACP runs against the local `agy acp --stdio` binary when
// SUPERLEO_ACP_LIVE=1 is set.
func TestLiveAgyACP(t *testing.T) {
	if os.Getenv("SUPERLEO_ACP_LIVE") != "1" {
		t.Skip("set SUPERLEO_ACP_LIVE=1 to run against local agy")
	}
	bin, err := exec.LookPath("agy")
	if err != nil {
		t.Fatalf("agy not on PATH: %v", err)
	}
	var text strings.Builder
	c, err := Start(context.Background(), Config{
		Binary: bin,
		Args:   []string{"acp", "--stdio", "--dangerously-skip-permissions"},
		Dir:    t.TempDir(),
		OnUpdate: func(u Update) {
			if u.SessionUpdate == "agent_message_chunk" {
				text.WriteString(u.ChunkText())
			}
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	if _, err := c.Initialize(ctx); err != nil {
		t.Fatal(err)
	}
	sess, err := c.NewSession(ctx, NewSessionParams{Cwd: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	res, err := c.Prompt(ctx, sess.SessionID, "Reply with exactly one word: PONG")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(strings.ToUpper(text.String()), "PONG") {
		t.Fatalf("unexpected reply %q (stop=%s)", text.String(), res.StopReason)
	}
	fmt.Printf("live agy acp ok: session=%s reply=%q in=%d out=%d\n", sess.SessionID, strings.TrimSpace(text.String()), res.Usage.InputTokens, res.Usage.OutputTokens)
}

func TestMCPServerMarshalJSONEmitsRequiredEmptyArrays(t *testing.T) {
	httpRaw, err := json.Marshal(MCPServer{Type: "http", Name: "hive", URL: "http://127.0.0.1:43782/mcp"})
	if err != nil {
		t.Fatal(err)
	}
	if got := string(httpRaw); got != `{"type":"http","name":"hive","url":"http://127.0.0.1:43782/mcp","headers":[]}` {
		t.Fatalf("http mcp server json: %s", got)
	}

	stdioRaw, err := json.Marshal(MCPServer{Name: "noted", Command: "/opt/noted"})
	if err != nil {
		t.Fatal(err)
	}
	if got := string(stdioRaw); got != `{"name":"noted","command":"/opt/noted","args":[],"env":[]}` {
		t.Fatalf("stdio mcp server json: %s", got)
	}
}

func TestLoadSessionPreservesIDWhenOmittedAndSetConfigOption(t *testing.T) {
	c := startMockClient(t, "omit-load-id", nil, nil)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if _, err := c.Initialize(ctx); err != nil {
		t.Fatal(err)
	}
	sess, err := c.LoadSession(ctx, LoadSessionParams{SessionID: "sess-existing", Cwd: "/tmp"})
	if err != nil {
		t.Fatal(err)
	}
	if sess.SessionID != "sess-existing" {
		t.Fatalf("expected LoadSession to preserve SessionID, got %q", sess.SessionID)
	}
	if err := c.SetConfigOption(ctx, sess.SessionID, "reasoning_effort", "medium"); err != nil {
		t.Fatalf("SetConfigOption failed: %v", err)
	}
}

func TestPromptResultEffectiveUsageAndGrokToolUpdate(t *testing.T) {
	raw := []byte(`{"stopReason":"end_turn","_meta":{"usage":{"inputTokens":42914,"outputTokens":126,"cachedReadTokens":2560,"reasoningTokens":116,"totalTokens":43040}}}`)
	var pr PromptResult
	if err := json.Unmarshal(raw, &pr); err != nil {
		t.Fatal(err)
	}
	u := pr.EffectiveUsage()
	if u.InputTokens != 42914 || u.OutputTokens != 126 || u.CachedReadTokens != 2560 || u.ThoughtTokens != 116 {
		t.Fatalf("unexpected EffectiveUsage: %+v", u)
	}

	upd := Update{
		Title:    "use_tool",
		RawInput: map[string]any{"tool_name": "hive__superleo_ping", "tool_input": map[string]any{}},
		RawOutput: map[string]any{
			"type": "MCP", "server_name": "hive", "tool_name": "superleo_ping",
			"output": map[string]any{"Ok": map[string]any{"content": []any{map[string]any{"type": "text", "text": "HIVE_ALIVE_999"}}}},
		},
	}
	if got := upd.ToolName(); got != "mcp__hive__superleo_ping" {
		t.Fatalf("ToolName=%q", got)
	}
	if got := upd.OutputText(); got != "HIVE_ALIVE_999" {
		t.Fatalf("OutputText=%q", got)
	}
	if upd.ToolFailed() {
		t.Fatal("expected ToolFailed=false")
	}

	errUpd := Update{
		Status:    "completed",
		RawOutput: map[string]any{"output": map[string]any{"Err": "denied"}},
	}
	if !errUpd.ToolFailed() || errUpd.OutputText() != "denied" {
		t.Fatalf("expected Err output to mark failed: failed=%v text=%q", errUpd.ToolFailed(), errUpd.OutputText())
	}
}
