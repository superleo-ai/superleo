package app

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestParseAgyHookEvent(t *testing.T) {
	// SessionStart
	ev, ok := parseAgyHookEvent("SessionStart", []byte(`{
		"conversationId": "agy-conv-1",
		"cwd": "/Users/me/dev/superleo",
		"hookEventName": "SessionStart"
	}`), nil)
	if !ok || ev.CLI != "agy" || ev.Event != "SessionStart" || ev.Session != "agy-conv-1" || ev.Cwd != "/Users/me/dev/superleo" {
		t.Fatalf("SessionStart: ok=%v ev=%+v", ok, ev)
	}

	// PreInvocation: only invocationNum == 0 emits UserPromptSubmit.
	ev, ok = parseAgyHookEvent("PreInvocation", []byte(`{
		"conversationId": "agy-conv-1",
		"workspacePaths": ["/Users/me/dev/superleo"],
		"hookEventName": "PreInvocation",
		"invocationNum": 0
	}`), nil)
	if !ok || ev.Event != "UserPromptSubmit" || ev.Cwd != "/Users/me/dev/superleo" {
		t.Fatalf("PreInvocation inv=0: ok=%v ev=%+v", ok, ev)
	}
	if _, ok := parseAgyHookEvent("PreInvocation", []byte(`{
		"conversationId": "agy-conv-1",
		"hookEventName": "PreInvocation",
		"invocationNum": 2
	}`), nil); ok {
		t.Fatal("PreInvocation inv=2 should be ignored")
	}

	// PreToolUse / PostToolUse extract toolCall.name.
	ev, ok = parseAgyHookEvent("PreToolUse", []byte(`{
		"conversationId": "agy-conv-1",
		"cwd": "/Users/me/dev/superleo",
		"hookEventName": "PreToolUse",
		"toolCall": {"id": "t1", "name": "run_command", "args": {"CommandLine": "SECRET"}}
	}`), nil)
	if !ok || ev.Event != "PreToolUse" || ev.Tool != "run_command" || ev.Input != "" {
		t.Fatalf("PreToolUse: ok=%v ev=%+v", ok, ev)
	}

	// Stop normal: reads transcript.
	ev, ok = parseAgyHookEvent("Stop", []byte(`{
		"conversationId": "agy-conv-1",
		"cwd": "/Users/me/dev/superleo",
		"transcriptPath": "/tmp/t.jsonl",
		"terminationReason": "NO_TOOL_CALL",
		"fullyIdle": true
	}`), func(path string) string {
		if path != "/tmp/t.jsonl" {
			t.Errorf("unexpected transcript path %q", path)
		}
		return "All tests passed."
	})
	if !ok || ev.Event != "Stop" || ev.Text != "All tests passed." || ev.Kind != "" {
		t.Fatalf("Stop: ok=%v ev=%+v", ok, ev)
	}

	// Stop USER_CANCELED: marks user_canceled so phone is not notified.
	ev, ok = parseAgyHookEvent("Stop", []byte(`{
		"conversationId": "agy-conv-1",
		"terminationReason": "USER_CANCELED"
	}`), nil)
	if !ok || ev.Event != "Stop" || ev.Kind != "user_canceled" {
		t.Fatalf("Stop USER_CANCELED: ok=%v ev=%+v", ok, ev)
	}
	if ccShouldNotify(ccReport{ccHookEvent: ev, Away: true}, true, "") {
		t.Fatal("USER_CANCELED should not raise a phone notification")
	}

	// Stop ERROR -> StopFailure.
	ev, ok = parseAgyHookEvent("Stop", []byte(`{
		"conversationId": "agy-conv-1",
		"terminationReason": "ERROR",
		"error": "quota exceeded"
	}`), nil)
	if !ok || ev.Event != "StopFailure" || ev.Kind != "error" || !strings.Contains(ev.Text, "quota exceeded") {
		t.Fatalf("Stop ERROR: ok=%v ev=%+v", ok, ev)
	}
}

func TestReadAgyTranscriptTurn(t *testing.T) {
	p := filepath.Join(t.TempDir(), "transcript_full.jsonl")
	lines := []string{
		`{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","content":"first question"}`,
		`{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","content":"first answer"}`,
		`{"step_index":2,"source":"USER_EXPLICIT","type":"USER_INPUT","content":"second question"}`,
		`{"step_index":3,"source":"MODEL","type":"PLANNER_RESPONSE","tool_calls":[{"name":"read_file"}]}`,
		`{"step_index":4,"source":"MODEL","type":"GENERIC","content":"file body"}`,
		`{"step_index":5,"source":"MODEL","type":"PLANNER_RESPONSE","content":"second answer part 1"}`,
		`{"step_index":6,"source":"MODEL","type":"PLANNER_RESPONSE","content":"second answer part 2"}`,
	}
	if err := os.WriteFile(p, []byte(strings.Join(lines, "\n")+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	got := readAgyTranscriptTurn(p)
	want := "second answer part 1\n\nsecond answer part 2"
	if got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestAgyCCNoticeAndPhoneRelay(t *testing.T) {
	now := time.Now()
	rep := ccReport{
		ccHookEvent: ccHookEvent{
			CLI:     "agy",
			Event:   "Stop",
			Session: "agy-sess-1",
			Cwd:     "/Users/me/Things/dev/apps/superleo",
			Text:    "Build succeeded.",
		},
		Host: "mac",
		Away: true,
	}
	n := ccNotice("mac", rep, "", now)
	if n.Source != "agy" || n.Title != "agy · mac · superleo" || n.Key != "cc:agy-sess-1" || !n.Push {
		t.Fatalf("unexpected agy notice: %+v", n)
	}
	if n.Reply == nil || n.Reply.Session != "agy-sess-1" || n.Reply.Agent != "mac" {
		t.Fatalf("unexpected agy notice reply target: %+v", n.Reply)
	}

	// Verify handleCCHook observes agy session, returns parked reply on Stop,
	// and tracks activity under cli_activity["agy"].
	t.Setenv("SUPERLEO_HOME", t.TempDir())
	a := NewApp()
	ccLocalState().queue.Push("agy-sess-relay", "ship it")

	body, _ := json.Marshal(ccHookEvent{
		CLI:     "agy",
		Event:   "Stop",
		Session: "agy-sess-relay",
		Cwd:     "/Users/me/dev/superleo",
		Text:    "Ready to merge.",
	})
	req := httptest.NewRequest(http.MethodPost, ccHookPath, bytes.NewReader(body))
	rec := httptest.NewRecorder()
	a.handleCCHook(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Reply string `json:"reply"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if resp.Reply != "ship it" {
		t.Fatalf("got reply %q, want %q", resp.Reply, "ship it")
	}
}

func TestMergeAndInstallAgyHooks(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "hooks.json")
	existing := "{\n  \"other-hook\": {\n    \"Stop\": [\n      {\"type\": \"command\", \"command\": \"echo keep\"}\n    ]\n  }\n}\n"
	if err := os.WriteFile(path, []byte(existing), 0o644); err != nil {
		t.Fatal(err)
	}

	ok, err := installAgyHooks(dir, "/usr/local/bin/superleo", "/usr/local/bin/superleo-cchook")
	if err != nil || !ok {
		t.Fatalf("first install: ok=%v err=%v", ok, err)
	}
	// Backup created.
	if _, err := os.Stat(path + ".superleo.bak"); err != nil {
		t.Fatalf("expected backup: %v", err)
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var doc map[string]json.RawMessage
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	if _, hasOther := doc["other-hook"]; !hasOther {
		t.Fatalf("existing hook was dropped: %s", raw)
	}
	var spec agyHookSpec
	if err := json.Unmarshal(doc["superleo"], &spec); err != nil {
		t.Fatalf("decode superleo spec: %v", err)
	}
	if len(spec.SessionStart) != 1 || !strings.Contains(spec.SessionStart[0].Command, "hook --cli agy SessionStart") {
		t.Fatalf("SessionStart: %+v", spec.SessionStart)
	}
	if len(spec.Stop) != 1 || !strings.Contains(spec.Stop[0].Command, "hook --cli agy Stop") {
		t.Fatalf("Stop: %+v", spec.Stop)
	}
	if len(spec.PreInvocation) != 1 || !strings.Contains(spec.PreInvocation[0].Command, "superleo-cchook --cli agy PreInvocation") {
		t.Fatalf("PreInvocation: %+v", spec.PreInvocation)
	}
	if len(spec.PreToolUse) != 1 || spec.PreToolUse[0].Matcher != "*" || len(spec.PreToolUse[0].Hooks) != 1 {
		t.Fatalf("PreToolUse: %+v", spec.PreToolUse)
	}
	if len(spec.PostToolUse) != 1 || spec.PostToolUse[0].Matcher != "*" || len(spec.PostToolUse[0].Hooks) != 1 {
		t.Fatalf("PostToolUse: %+v", spec.PostToolUse)
	}

	// Idempotent second run.
	ok, err = installAgyHooks(dir, "/usr/local/bin/superleo", "/usr/local/bin/superleo-cchook")
	if err != nil || ok {
		t.Fatalf("second install should be no-op: ok=%v err=%v", ok, err)
	}
}
