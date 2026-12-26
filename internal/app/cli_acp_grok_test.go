package app

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/liliang-cn/superleo/internal/acp"
	"github.com/liliang-cn/superleo/internal/backend"
)

// TestHelperGrokACP is the grok process the queen tests start. Left alone it
// passes without speaking; the stand-in script sets GO_WANT_GROK_ACP_MOCK and
// execs this test binary, and then this is the ACP server on stdin/stdout.
// go test prints a non-JSON line before the test runs, which the client skips.
func TestHelperGrokACP(t *testing.T) {
	if os.Getenv("GO_WANT_GROK_ACP_MOCK") != "1" {
		return
	}
	in := bufio.NewReaderSize(os.Stdin, 1<<20)
	out := bufio.NewWriterSize(os.Stdout, 1<<20)
	write := func(v any) {
		raw, err := json.Marshal(v)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		_, _ = out.Write(append(raw, '\n'))
		_ = out.Flush()
	}
	logLine := func(method string, params json.RawMessage) {
		f, err := os.OpenFile(os.Getenv("MOCK_ACP_LOG"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		fmt.Fprintf(f, "%s\t%s\n", method, params)
		_ = f.Close()
	}

	for {
		line, err := in.ReadBytes('\n')
		line = bytes.TrimSpace(line)
		if len(line) == 0 || line[0] != '{' {
			if err != nil {
				os.Exit(0)
			}
			continue
		}
		var env struct {
			ID     json.RawMessage `json:"id"`
			Method string          `json:"method"`
			Params json.RawMessage `json:"params"`
		}
		if json.Unmarshal(line, &env) != nil || env.Method == "" {
			if err != nil {
				os.Exit(0)
			}
			continue
		}
		logLine(env.Method, env.Params)
		switch env.Method {
		case "initialize":
			write(map[string]any{
				"jsonrpc": "2.0", "id": env.ID,
				"result": map[string]any{
					"protocolVersion": 1,
					"authMethods":     []any{map[string]string{"id": "cached_token"}},
				},
			})
		case "authenticate":
			write(map[string]any{"jsonrpc": "2.0", "id": env.ID, "result": map[string]any{}})
		case "session/new":
			write(map[string]any{"jsonrpc": "2.0", "id": env.ID, "result": map[string]any{"sessionId": "sess-grok-1"}})
		case "session/load":
			// Real Grok 2.x replays prior turns' session/update notifications
			// during session/load per the ACP spec, and omits sessionId in the
			// result. These replayed updates must never leak into the new turn.
			say(write, "PRIOR TURN REPLAY SHOULD BE IGNORED ")
			write(map[string]any{
				"jsonrpc": "2.0", "method": "session/update",
				"params": map[string]any{
					"sessionId": "sess-grok-1",
					"update": map[string]any{
						"sessionUpdate": "tool_call",
						"toolCallId":    "old-t1",
						"title":         "old_replayed_tool",
					},
				},
			})
			write(map[string]any{"jsonrpc": "2.0", "id": env.ID, "result": map[string]any{"modes": map[string]any{"currentModeId": "default"}}})
		case "session/set_config_option", "session/set_mode":
			write(map[string]any{"jsonrpc": "2.0", "id": env.ID, "result": map[string]any{}})
		case "session/prompt":
			text := promptText(env.Params)
			if strings.Contains(text, "ASK_HIVE") {
				write(map[string]any{
					"jsonrpc": "2.0", "id": 9001, "method": "session/request_permission",
					"params": map[string]any{
						"sessionId": "sess-grok-1",
						"toolCall": map[string]any{
							"toolCallId": "t1", "title": "use_tool",
							"rawInput": map[string]any{"tool_name": "hive__superleo_hive_members", "tool_input": map[string]any{}},
						},
						"options": []any{
							map[string]any{"optionId": "allow", "name": "Allow", "kind": "allow_once"},
							map[string]any{"optionId": "reject", "name": "Reject", "kind": "reject_once"},
						},
					},
				})
				say(write, "hive="+readPermission(in))
			} else {
				say(write, "hive 里有")
				say(write, "两个成员。")
			}
			write(map[string]any{
				"jsonrpc": "2.0", "id": env.ID,
				"result": map[string]any{
					"stopReason": "end_turn",
					"_meta": map[string]any{
						"usage": map[string]any{"inputTokens": 11, "outputTokens": 7, "cachedReadTokens": 3, "reasoningTokens": 2},
					},
				},
			})
			os.Exit(0)
		default:
			if len(bytes.TrimSpace(env.ID)) > 0 && string(bytes.TrimSpace(env.ID)) != "null" {
				write(map[string]any{
					"jsonrpc": "2.0", "id": env.ID,
					"error": map[string]any{"code": -32601, "message": "not mocked: " + env.Method},
				})
			}
		}
		if err != nil {
			os.Exit(0)
		}
	}
}

func say(write func(any), text string) {
	write(map[string]any{
		"jsonrpc": "2.0", "method": "session/update",
		"params": map[string]any{"update": map[string]any{
			"sessionUpdate": "agent_message_chunk",
			"content":       map[string]any{"type": "text", "text": text},
		}},
	})
}

func promptText(params json.RawMessage) string {
	var p struct {
		Prompt []struct {
			Text string `json:"text"`
		} `json:"prompt"`
	}
	_ = json.Unmarshal(params, &p)
	if len(p.Prompt) == 0 {
		return ""
	}
	return p.Prompt[0].Text
}

// readPermission waits up to two seconds for the permission response. A bug
// that asks the person instead of allowing hive fails here, not after the
// fifteen-minute card.
func readPermission(in *bufio.Reader) string {
	_ = os.Stdin.SetReadDeadline(time.Now().Add(2 * time.Second))
	defer func() { _ = os.Stdin.SetReadDeadline(time.Time{}) }()
	for {
		line, err := in.ReadBytes('\n')
		line = bytes.TrimSpace(line)
		if len(line) > 0 && line[0] == '{' {
			var resp struct {
				Result struct {
					Outcome struct {
						OptionID string `json:"optionId"`
					} `json:"outcome"`
				} `json:"result"`
			}
			if json.Unmarshal(line, &resp) == nil && resp.Result.Outcome.OptionID != "" {
				return resp.Result.Outcome.OptionID
			}
		}
		if err != nil {
			return "timeout"
		}
	}
}

// grokMock is a grok binary: --version for discovery, and otherwise the ACP
// helper above. argv.log is each launch's arguments; acp.log is the protocol.
func grokMock(t *testing.T) (bin, dir string) {
	t.Helper()
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	dir = t.TempDir()
	script := fmt.Sprintf(`#!/bin/sh
if [ "$1" = "--version" ]; then echo "grok 1.0.0"; exit 0; fi
printf '%%s\n' "$*" >> %q
export GO_WANT_GROK_ACP_MOCK=1
export MOCK_ACP_LOG=%q
exec %q -test.run='^TestHelperGrokACP$'
`, filepath.Join(dir, "argv.log"), filepath.Join(dir, "acp.log"), exe)
	bin = filepath.Join(dir, "grok")
	if err := os.WriteFile(bin, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	return bin, dir
}

func newGrokHarness(t *testing.T, unattended bool) (*engineHarness, string) {
	t.Helper()
	h := newEngineHarness(t, fakeClaudeTurn, 0)
	bin, dir := grokMock(t)
	h.dir = dir
	h.a.settings.ExternalAgents.Binaries = map[string]string{"grok": bin}
	h.a.settings.ExternalAgents.Unattended = unattended
	h.a.settings.Hive.QueenEngine = "grok"
	if !unattended {
		// Ask stays on only while the gate is on and YOLO is not. The harness
		// has no service, and the gate lookup would panic on that.
		h.a.gateForMCP = backend.NewToolGate(true, filepath.Join(t.TempDir(), "audit.jsonl"))
	}
	return h, dir
}

func grokACPSpoke(dir string) (methods, prompts []string, body string) {
	raw, err := os.ReadFile(filepath.Join(dir, "acp.log"))
	if err != nil {
		return nil, nil, ""
	}
	body = string(raw)
	for _, line := range strings.Split(body, "\n") {
		method, params, ok := strings.Cut(line, "\t")
		if !ok || method == "" {
			continue
		}
		methods = append(methods, method)
		if method == "session/prompt" {
			prompts = append(prompts, promptText(json.RawMessage(params)))
		}
	}
	return methods, prompts, body
}

func redactRun(s string) string {
	s = strings.ReplaceAll(s, "\n", " ")
	for _, p := range []string{"sai_queen_", "sai_"} {
		for {
			i := strings.Index(s, p)
			if i < 0 {
				break
			}
			j := i + len(p)
			for j < len(s) && (s[j] == '_' || s[j] == '-' || (s[j] >= '0' && s[j] <= '9') || (s[j] >= 'A' && s[j] <= 'Z') || (s[j] >= 'a' && s[j] <= 'z')) {
				j++
			}
			s = s[:i] + "sai_…" + s[j:]
		}
	}
	return s
}

func failGrok(t *testing.T, h *engineHarness, dir, msg string) {
	t.Helper()
	var errs []string
	for _, r := range h.a.CLIRuns() {
		if r.Error != "" {
			errs = append(errs, redactRun(r.Error))
		}
	}
	methods, prompts, _ := grokACPSpoke(dir)
	argv, _ := os.ReadFile(filepath.Join(dir, "argv.log"))
	t.Fatalf("%s\nruns: %s\nmethods: %v\nprompts: %q\nargv: %s", msg, strings.Join(errs, " | "), methods, prompts, strings.TrimSpace(string(argv)))
}

// Grok answers a queen turn over ACP: the answer streams, the hive token is
// filled into the MCP server rather than left as ${}, and the next turn
// resumes the session.
func TestGrokThinksForTheQueen(t *testing.T) {
	h, dir := newGrokHarness(t, true)
	id := h.a.SendChat("c1", "现在 hive 里有哪些成员？", nil)
	name, done := h.ev.wait(t, id)
	if name != "chat:done" || done["final"] != "hive 里有两个成员。" || done["engine"] != "grok" {
		failGrok(t, h, dir, fmt.Sprintf("%s %v", name, done))
	}
	var streamed string
	for _, p := range h.ev.all("chat:event", id) {
		if p["engine"] != "grok" {
			t.Fatalf("an event without its engine: %v", p)
		}
		if p["type"] == "partial" {
			streamed += p["content"].(string)
		}
	}
	if streamed != "hive 里有两个成员。" {
		t.Fatalf("streamed %q", streamed)
	}
	if len(h.owned()) != 0 {
		t.Fatalf("SuperLeo's own model ran: %v", h.owned())
	}

	name, done = h.ev.wait(t, h.a.SendChat("c1", "再说一遍", nil))
	if name != "chat:done" || done["engine"] != "grok" {
		failGrok(t, h, dir, fmt.Sprintf("resume %s %v", name, done))
	}
	methods, prompts, body := grokACPSpoke(dir)
	if strings.Contains(body, "${SUPERLEO_QUEEN_TOKEN}") {
		t.Fatal("the queen token was left as ${SUPERLEO_QUEEN_TOKEN}")
	}
	if !strings.Contains(body, "Bearer ") {
		t.Fatal("the hive server was not handed a bearer token")
	}
	if !strings.Contains(body, "In the hive you are q, the queen.") {
		failGrok(t, h, dir, "the queen's rules were not in the session")
	}
	if !strings.Contains(body, `"yoloMode":true`) {
		failGrok(t, h, dir, "an unattended run did not set yoloMode")
	}
	if !slices.Contains(methods, "authenticate") || !slices.Contains(methods, "session/load") {
		failGrok(t, h, dir, "the second turn did not resume")
	}
	if !slices.Contains(methods, "session/set_config_option") {
		failGrok(t, h, dir, "queen turn did not set reasoning_effort config option")
	}
	if len(prompts) < 2 || !strings.Contains(prompts[0], "<superleo_system_instructions>") || !strings.Contains(prompts[0], "In the hive you are q, the queen.") {
		failGrok(t, h, dir, "opening turn did not include queen system instructions")
	}
	if prompts[1] != "再说一遍" || strings.Contains(prompts[1], "哪些成员") || strings.Contains(prompts[1], "<superleo_system_instructions>") {
		failGrok(t, h, dir, "a resumed session was handed what it had already heard")
	}
	runs := h.a.CLIRuns()
	if len(runs) == 0 || runs[0].In != 14 || runs[0].Out != 9 || runs[0].Cache != 3 {
		failGrok(t, h, dir, fmt.Sprintf("usage from _meta.usage not recorded: %+v", runs[0]))
	}
	argv, err := os.ReadFile(filepath.Join(dir, "argv.log"))
	if err != nil {
		t.Fatal(err)
	}
	for _, line := range strings.Split(strings.TrimSpace(string(argv)), "\n") {
		if line != "--no-memory agent --no-leader --always-approve stdio" {
			t.Fatalf("argv %q", line)
		}
	}
}

// An attended run lets the hive server through without a card, and does not
// tell grok to approve everything itself.
func TestGrokLetsTheHiveThroughWithoutAsking(t *testing.T) {
	h, dir := newGrokHarness(t, false)
	id := h.a.SendChat("c1", "ASK_HIVE", nil)
	name, done := h.ev.wait(t, id)
	if name != "chat:done" || done["final"] != "hive=allow" || done["engine"] != "grok" {
		failGrok(t, h, dir, fmt.Sprintf("%s %v", name, done))
	}
	for _, p := range h.ev.all("chat:event", id) {
		if p["type"] == "state_update" {
			if s, _ := p["content"].(string); strings.Contains(s, "waiting for your approval") {
				t.Fatal("hive waited on a card")
			}
		}
	}
	_, _, body := grokACPSpoke(dir)
	if strings.Contains(body, "yoloMode") {
		t.Fatal("an attended run set yoloMode")
	}
	argv, err := os.ReadFile(filepath.Join(dir, "argv.log"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.TrimSpace(string(argv)) != "--no-memory agent --no-leader stdio" {
		t.Fatalf("argv %q", strings.TrimSpace(string(argv)))
	}
}

func TestGrokAuthMethod(t *testing.T) {
	t.Setenv("XAI_API_KEY", "")
	if got, err := grokAuthMethod(nil); err != nil || got != "" {
		t.Fatalf("no methods: %q %v", got, err)
	}
	got, err := grokAuthMethod([]acp.AuthMethod{{ID: "cached_token"}, {ID: "xai.api_key"}, {ID: "grok.com"}})
	if err != nil || got != "cached_token" {
		t.Fatalf("cached: %q %v", got, err)
	}
	if _, err := grokAuthMethod([]acp.AuthMethod{{ID: "grok.com"}}); err == nil || !strings.Contains(err.Error(), "run grok login first") {
		t.Fatalf("browser sign-in: %v", err)
	}
	if _, err := grokAuthMethod([]acp.AuthMethod{{ID: "xai.api_key"}}); err == nil {
		t.Fatal("a key that is not set was accepted")
	}
	t.Setenv("XAI_API_KEY", "xai-test")
	got, err = grokAuthMethod([]acp.AuthMethod{{ID: "xai.api_key"}})
	if err != nil || got != "xai.api_key" {
		t.Fatalf("key: %q %v", got, err)
	}
}

func TestGrokACPArgs(t *testing.T) {
	if got := grokACPArgs("", true, false); !slices.Equal(got, []string{"--no-memory", "agent", "--no-leader", "stdio"}) {
		t.Fatalf("attended %q", got)
	}
	if got := grokACPArgs("", false, false); !slices.Equal(got, []string{"--no-memory", "agent", "--no-leader", "--always-approve", "stdio"}) {
		t.Fatalf("unattended %q", got)
	}
	if got := grokACPArgs("grok-4", false, true); !slices.Equal(got, []string{"--no-memory", "agent", "--no-leader", "--model", "grok-4", "stdio"}) {
		t.Fatalf("read-only %q", got)
	}
}

func TestGrokSessionMeta(t *testing.T) {
	if grokSessionMeta("  ", true, false) != nil {
		t.Fatal("an attended run with no rules produced meta")
	}
	got := grokSessionMeta(" be the queen ", false, false)
	if got["rules"] != "be the queen" || got["yoloMode"] != true {
		t.Fatalf("%v", got)
	}
	got = grokSessionMeta("be the queen", false, true)
	if _, ok := got["yoloMode"]; ok || got["rules"] != "be the queen" {
		t.Fatalf("read-only %v", got)
	}
}

func TestTheQueensServersAreFilledInBeforeGrokSeesThem(t *testing.T) {
	raw, err := json.Marshal(acpMCPServersFromKit(queenTestKit()))
	if err != nil {
		t.Fatal(err)
	}
	s := string(raw)
	if strings.Contains(s, "${") {
		t.Fatal("a ${} reference was left in the MCP servers")
	}
	if !strings.Contains(s, "Bearer sai_secret_q") || !strings.Contains(s, "noted_secret") || !strings.Contains(s, "/opt/noted") {
		t.Fatal("a server was not filled in")
	}
}

func TestGrokAllowsTheQueensHiveWithoutAsking(t *testing.T) {
	kit := queenTestKit()
	if !acpQueenToolAllowed(kit, acp.Update{Name: "call_mcp_tool", RawInput: map[string]any{"ServerName": "hive", "ToolName": "superleo_hive_members"}}) {
		t.Fatal("hive was asked about")
	}
	if !acpQueenToolAllowed(kit, acp.Update{Name: "mcp__hive__superleo_hive_members"}) {
		t.Fatal("a hive tool named the claude way was asked about")
	}
	if !acpQueenToolAllowed(kit, acp.Update{Title: "use_tool", RawInput: map[string]any{"tool_name": "hive__superleo_hive_members"}}) {
		t.Fatal("a hive tool named the grok use_tool way was asked about")
	}
	if acpQueenToolAllowed(kit, acp.Update{Name: "bash", RawInput: map[string]any{"command": "ls"}}) {
		t.Fatal("a shell was let through")
	}
	if acpQueenToolAllowed(kit, acp.Update{Name: "call_mcp_tool", RawInput: map[string]any{"ServerName": "other"}}) {
		t.Fatal("another server was let through")
	}
}

func TestTryCodingToolWorksForGrokACP(t *testing.T) {
	h, _ := newGrokHarness(t, true)
	bin := h.a.settings.ExternalAgents.Binaries["grok"]
	got := h.a.TryCodingTool("", CodingToolEdit{Kind: "found", ID: "grok", Path: bin})
	if !got.OK || !strings.Contains(got.Text, "hive 里有两个成员") {
		t.Fatalf("TryCodingTool(grok) failed: %+v", got)
	}
}

// grokMock's --version has to answer, or discovery waits on it.
func TestGrokMockAnswersVersion(t *testing.T) {
	bin, _ := grokMock(t)
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, bin, "--version").Output()
	if err != nil || strings.TrimSpace(string(out)) != "grok 1.0.0" {
		t.Fatalf("%q %v", out, err)
	}
}
