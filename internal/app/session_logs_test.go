package app

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

// A picture pasted into a terminal Claude Code session, with a prompt or in
// a message typed while a turn ran, shows up in the log as a reference that
// reads back the picture itself.
func TestClaudeSessionPictures(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	dir := filepath.Join(home, ".claude", "projects", "-p")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	lines := []string{
		`{"type":"user","uuid":"u1","timestamp":"2026-11-25T01:00:00Z","message":{"role":"user","content":[{"type":"text","text":"[Image #1] look"},{"type":"image","source":{"type":"base64","media_type":"image/png","data":"UE5H"}}]}}`,
		`{"type":"assistant","uuid":"a1","timestamp":"2026-11-25T01:00:01Z","message":{"role":"assistant","content":[{"type":"text","text":"ok"}]}}`,
		`{"type":"attachment","uuid":"q1","timestamp":"2026-11-25T01:00:02Z","attachment":{"type":"queued_command","origin":{"kind":"human"},"prompt":[{"type":"text","text":"[Image #2] and this"},{"type":"image","source":{"type":"base64","media_type":"image/jpeg","data":"SlBH"}}]}}`,
		`{"type":"attachment","uuid":"h1","timestamp":"2026-11-25T01:00:03Z","attachment":{"type":"hook_success","content":"x"}}`,
		`{"type":"attachment","uuid":"q2","timestamp":"2026-11-25T01:00:04Z","attachment":{"type":"queued_command","origin":{"kind":"task-notification"},"prompt":"not the person"}}`,
	}
	if err := os.WriteFile(filepath.Join(dir, "s1.jsonl"), []byte(strings.Join(lines, "\n")+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	log, err := readSessionLog("claude", "s1")
	if err != nil {
		t.Fatal(err)
	}
	var you []CLIRunEvent
	for _, e := range log.Events {
		if e.Kind == "you" {
			you = append(you, e)
		}
	}
	if len(you) != 2 {
		t.Fatalf("what the person said: %+v", you)
	}
	if you[0].Text != "[Image #1] look" || !reflect.DeepEqual(you[0].Images, []string{"u1/1"}) {
		t.Fatalf("prompt with a picture: %+v", you[0])
	}
	if you[1].Text != "[Image #2] and this" || !reflect.DeepEqual(you[1].Images, []string{"q1/1"}) {
		t.Fatalf("message typed mid-turn: %+v", you[1])
	}

	for ref, want := range map[string]string{"u1/1": "data:image/png;base64,UE5H", "q1/1": "data:image/jpeg;base64,SlBH"} {
		got, err := readSessionImage("claude", "s1", ref)
		if err != nil || got != want {
			t.Fatalf("%s: %q, %v", ref, got, err)
		}
	}
	for _, ref := range []string{"u1/0", "a1/0", "nope/1", "u1", "u1/x"} {
		if _, err := readSessionImage("claude", "s1", ref); err == nil {
			t.Fatalf("%s read as a picture", ref)
		}
	}
}

func TestAgySessionLog(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	dir := filepath.Join(home, ".gemini", "antigravity-cli", "brain", "conv-1", ".system_generated", "logs")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	lines := []string{
		`{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","created_at":"2026-12-26T02:29:35Z","content":"<USER_REQUEST>\n修一下手机连接\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nnow\n</ADDITIONAL_METADATA>"}`,
		`{"step_index":1,"source":"SYSTEM_SDK","type":"SYSTEM_MESSAGE","created_at":"2026-12-26T02:29:36Z","content":"injected system message"}`,
		`{"step_index":2,"source":"MODEL","type":"PLANNER_RESPONSE","created_at":"2026-12-26T02:29:37Z","content":"正在排查中","tool_calls":[{"name":"default_api:run_command","args":{"toolSummary":"\"Check ports\"","CommandLine":"\"lsof -i\""}}]}`,
		`{"step_index":3,"source":"MODEL","type":"GENERIC","created_at":"2026-12-26T02:29:38Z","content":"Created At: 2026-12-26\nCompleted At: 2026-12-26\nLISTEN :43561"}`,
	}
	if err := os.WriteFile(filepath.Join(dir, "transcript.jsonl"), []byte(strings.Join(lines, "\n")+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	log, err := readSessionLog("agy", "conv-1")
	if err != nil {
		t.Fatal(err)
	}
	if len(log.Events) != 4 {
		t.Fatalf("got %d events: %+v", len(log.Events), log.Events)
	}
	if log.Events[0].Kind != "you" || log.Events[0].Text != "修一下手机连接" {
		t.Fatalf("event 0: %+v", log.Events[0])
	}
	if log.Events[1].Kind != "text" || log.Events[1].Text != "正在排查中" {
		t.Fatalf("event 1: %+v", log.Events[1])
	}
	if log.Events[2].Kind != "tool" || log.Events[2].Tool != "run_command" || log.Events[2].Detail != "Check ports" {
		t.Fatalf("event 2: %+v", log.Events[2])
	}
	if log.Events[3].Kind != "result" || log.Events[3].Text != "LISTEN :43561" {
		t.Fatalf("event 3: %+v", log.Events[3])
	}
	if !sessionLogCLIs["agy"] {
		t.Fatal("agy missing from sessionLogCLIs")
	}
}
