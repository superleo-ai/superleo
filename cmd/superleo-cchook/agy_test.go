package main

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestAgyHooksReachTheNodeAsAgy(t *testing.T) {
	sock, got := node(t, true)
	t.Setenv("SUPERLEO_HOOK_SOCKET", sock)
	t.Setenv("SUPERLEO_CLI_RUN", "")
	t.Setenv("TMUX_PANE", "")
	in := []struct{ event, payload string }{
		{"PreInvocation", `{"conversationId":"ag-1","cwd":"/Users/me/code/superleo","hookEventName":"PreInvocation","invocationNum":0,"lastUserInput":"PROMPT-SECRET"}`},
		{"PreInvocation", `{"conversationId":"ag-1","cwd":"/Users/me/code/superleo","hookEventName":"PreInvocation","invocationNum":2}`}, // follow-up model call skipped
		{"PreToolUse", `{"conversationId":"ag-1","workspacePaths":["/Users/me/code/superleo"],"hookEventName":"PreToolUse","toolCall":{"id":"t1","name":"run_command","args":{"CommandLine":"ARG-SECRET"}}}`},
		{"PostToolUse", `{"conversationId":"ag-1","cwd":"/Users/me/code/superleo","hookEventName":"PostToolUse","toolCall":{"id":"t1","name":"run_command"}}`},
	}
	for _, c := range in {
		runWith(t, []string{"--cli", "agy", c.event}, c.payload)
	}
	for _, want := range []event{
		{CLI: "agy", Event: "UserPromptSubmit", Session: "ag-1", Cwd: "superleo"},
		{CLI: "agy", Event: "PreToolUse", Session: "ag-1", Cwd: "superleo", Tool: "run_command"},
		{CLI: "agy", Event: "PostToolUse", Session: "ag-1", Cwd: "superleo", Tool: "run_command"},
	} {
		select {
		case b := <-got:
			var ev event
			if err := json.Unmarshal([]byte(b), &ev); err != nil || ev != want {
				t.Fatalf("node got %s, want %+v", b, want)
			}
			for _, s := range []string{"SECRET", "/Users/me", "lastUserInput", "CommandLine"} {
				if strings.Contains(b, s) {
					t.Fatalf("%q reached the node: %s", s, b)
				}
			}
		case <-time.After(2 * time.Second):
			t.Fatalf("the node never heard %+v", want)
		}
	}
	select {
	case b := <-got:
		t.Fatalf("the node heard more: %s", b)
	case <-time.After(200 * time.Millisecond):
	}
}
