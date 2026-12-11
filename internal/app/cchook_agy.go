package app

// Antigravity CLI (`agy`) hook handling (`superleo hook --cli agy <Event>`).
//
// Antigravity hooks (configured in ~/.gemini/config/hooks.json) send camelCase
// JSON on stdin (conversationId, transcriptPath, hookEventName, toolCall, …)
// and read {"decision":"continue","reason":"..."} on Stop to continue a turn
// with a reply parked from the phone.

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"strings"
	"time"
)

type agyHookPayload struct {
	ConversationID     string   `json:"conversationId"`
	WorkspacePaths     []string `json:"workspacePaths"`
	TranscriptPath     string   `json:"transcriptPath"`
	HookEventName      string   `json:"hookEventName"`
	Cwd                string   `json:"cwd"`
	InvocationNum      int      `json:"invocationNum"`
	TerminationReason  string   `json:"terminationReason"`
	Error              string   `json:"error"`
	FullyIdle          *bool    `json:"fullyIdle"`
	ContinuationActive bool     `json:"continuationActive"`
	ToolCall           *struct {
		ID   string         `json:"id"`
		Name string         `json:"name"`
		Args map[string]any `json:"args"`
	} `json:"toolCall"`
}

// agyActivityOnly are the agy hook events that fire frequently inside a turn
// and only update live activity (never reading transcripts or pushing notices).
var agyActivityOnly = map[string]bool{
	"PreInvocation": true,
	"PreToolUse":    true,
	"PostToolUse":   true,
}

// parseAgyHookEvent converts one Antigravity CLI hook payload into a
// ccHookEvent ready for the local SuperLeo hook socket.
func parseAgyHookEvent(name string, raw []byte, readTurn func(path string) string) (ccHookEvent, bool) {
	var p agyHookPayload
	if json.Unmarshal(raw, &p) != nil {
		return ccHookEvent{}, false
	}
	name = strings.TrimSpace(name)
	if name == "" {
		name = strings.TrimSpace(p.HookEventName)
	}
	sid := strings.TrimSpace(p.ConversationID)
	if sid == "" || name == "" {
		return ccHookEvent{}, false
	}
	cwd := strings.TrimSpace(p.Cwd)
	if cwd == "" && len(p.WorkspacePaths) > 0 {
		cwd = strings.TrimSpace(p.WorkspacePaths[0])
	}
	ev := ccHookEvent{CLI: "agy", Session: sid, Cwd: cwd}
	switch name {
	case "SessionStart":
		ev.Event = "SessionStart"
	case "PreInvocation":
		// PreInvocation fires before every model call in a turn; only
		// invocationNum == 0 marks the start of a new user turn.
		if p.InvocationNum != 0 {
			return ccHookEvent{}, false
		}
		ev.Event = "UserPromptSubmit"
	case "PreToolUse", "PostToolUse":
		ev.Event = name
		if p.ToolCall != nil {
			ev.Tool = strings.TrimSpace(p.ToolCall.Name)
		}
	case "Stop":
		reason := strings.TrimSpace(p.TerminationReason)
		errText := strings.TrimSpace(p.Error)
		switch {
		case strings.EqualFold(reason, "ERROR") || errText != "":
			ev.Event = "StopFailure"
			if reason != "" {
				ev.Kind = strings.ToLower(reason)
			}
			var parts []string
			if errText != "" {
				parts = append(parts, errText)
			}
			if readTurn != nil && strings.TrimSpace(p.TranscriptPath) != "" {
				if txt := strings.TrimSpace(readTurn(p.TranscriptPath)); txt != "" {
					parts = append(parts, txt)
				}
			}
			ev.Text = strings.Join(parts, "\n\n")
		case strings.EqualFold(reason, "USER_CANCELED"):
			ev.Event = "Stop"
			ev.Kind = "user_canceled"
		default:
			ev.Event = "Stop"
			if readTurn != nil && strings.TrimSpace(p.TranscriptPath) != "" {
				ev.Text = strings.TrimSpace(readTurn(p.TranscriptPath))
			}
		}
	default:
		return ccHookEvent{}, false
	}
	ev.Text = clipFront(ev.Text, maxCCText)
	return ev, true
}

// agyHook handles `superleo hook --cli agy <Event>`.
func agyHook(argv []string) {
	name := ""
	if len(argv) > 0 {
		name = strings.TrimSpace(argv[0])
	}
	raw, err := io.ReadAll(io.LimitReader(os.Stdin, 8<<20))
	if err != nil {
		return
	}
	writeAgyEmpty := func(evName string) {
		// PreToolUse requires a decision ("allow"/"deny"/"ask"); leaving stdout
		// empty fails open without altering Antigravity's own permission rules.
		// All other hook events accept an empty JSON object cleanly.
		if evName != "PreToolUse" {
			_, _ = os.Stdout.WriteString("{}\n")
		}
	}
	if agyActivityOnly[name] {
		ev, ok := parseAgyHookEvent(name, raw, nil)
		if !ok {
			writeAgyEmpty(name)
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), ccActivityBudget)
		defer cancel()
		if ev.Event == "UserPromptSubmit" {
			ev.TTY = controllingTTY(ctx)
			ev.Pane = os.Getenv("TMUX_PANE")
		}
		tellCCHook(ctx, ccHookSockets(), ev)
		writeAgyEmpty(name)
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), hookBudget)
	defer cancel()
	ev, ok := parseAgyHookEvent(name, raw, agyTranscriptTurn(ctx))
	if !ok {
		writeAgyEmpty(name)
		return
	}
	if agyActivityOnly[ev.Event] || ccActivityOnly[ev.Event] {
		if ev.Event == "UserPromptSubmit" {
			ev.TTY = controllingTTY(ctx)
			ev.Pane = os.Getenv("TMUX_PANE")
		}
		tellCCHook(ctx, ccHookSockets(), ev)
		writeAgyEmpty(name)
		return
	}
	ev.TTY = controllingTTY(ctx)
	ev.Pane = os.Getenv("TMUX_PANE")

	reply := sendCCHook(ctx, ccHookSockets(), ev)
	if reply = strings.TrimSpace(reply); reply != "" && ev.Event == "Stop" && ev.Kind != "user_canceled" {
		_ = json.NewEncoder(os.Stdout).Encode(map[string]string{"decision": "continue", "reason": reply})
		return
	}
	writeAgyEmpty(name)
}

// agyTranscriptTurn reads the last assistant reply from an Antigravity
// transcript.jsonl file within the hook's budget.
func agyTranscriptTurn(ctx context.Context) func(string) string {
	return func(path string) string {
		ch := make(chan string, 1)
		go func() {
			ch <- readAgyTranscriptTurn(path)
		}()
		wait := 2 * time.Second
		if d, ok := ctx.Deadline(); ok {
			wait = time.Until(d) - time.Second
		}
		if wait <= 0 {
			return ""
		}
		select {
		case t := <-ch:
			return t
		case <-time.After(wait):
			return ""
		}
	}
}

// readAgyTranscriptTurn extracts the assistant's text from the final turn of an
// Antigravity transcript.jsonl file (PLANNER_RESPONSE entries after the last
// USER_INPUT).
func readAgyTranscriptTurn(path string) string {
	f, err := os.Open(strings.TrimSpace(path))
	if err != nil {
		return ""
	}
	defer f.Close()

	// Cap reading very large transcripts to the tail 4 MiB so a long session
	// stays well within hookBudget.
	const maxRead = 4 << 20
	if st, err := f.Stat(); err == nil && st.Size() > maxRead {
		if _, err := f.Seek(st.Size()-maxRead, io.SeekStart); err == nil {
			// Skip the partial line we landed in the middle of.
			r := bufio.NewReaderSize(f, 64<<10)
			_, _ = r.ReadBytes('\n')
			return scanAgyTranscript(r)
		}
	}
	return scanAgyTranscript(bufio.NewReaderSize(f, 64<<10))
}

func scanAgyTranscript(r *bufio.Reader) string {
	var turnParts []string
	var lastAny string
	for {
		line, err := r.ReadBytes('\n')
		if len(line) > 0 {
			var step struct {
				Source  string `json:"source"`
				Type    string `json:"type"`
				Content string `json:"content"`
			}
			if json.Unmarshal(line, &step) == nil {
				switch step.Type {
				case "USER_INPUT":
					turnParts = turnParts[:0]
				case "PLANNER_RESPONSE":
					if txt := strings.TrimSpace(step.Content); txt != "" {
						turnParts = append(turnParts, txt)
						lastAny = txt
					}
				}
			}
		}
		if err != nil {
			if errors.Is(err, io.EOF) {
				break
			}
			break
		}
	}
	if len(turnParts) > 0 {
		return strings.Join(turnParts, "\n\n")
	}
	return lastAny
}
