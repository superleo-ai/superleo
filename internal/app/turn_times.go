package app

import (
	"bufio"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/liliang-cn/superleo/internal/backend"
)

// When each ask in a conversation was made and how long its answer took.
//
// agent-go keeps no time on a message, so a reopened conversation could say
// what was asked but not when, nor how long the hive took over it — which is
// the first thing anyone wants to know when it felt slow. Each finished turn
// appends one line here, and ChatHistory lays the lines back onto the turns.
//
// A line names its ask by a hash of the text rather than by position: the
// transcript can lose turns to compaction or gain ones the agent injected, and
// a position would then point at the wrong message.
//
// The line also says who answered, when it was not SuperLeo's own agent: the
// queen engine's name, what that turn cost, and — for a turn SuperLeo's agent
// took because the engine could not — which engine it stood in for.
type turnTime struct {
	Hash      string    `json:"h"`
	At        time.Time `json:"at"`
	ElapsedMs int64     `json:"ms"`
	turnBy
}

// turnBy is who answered a turn; the zero value is SuperLeo's own agent.
type turnBy struct {
	Engine     string  `json:"e,omitempty"`
	CostUSD    float64 `json:"c,omitempty"`
	StoodInFor string  `json:"f,omitempty"`
	// InPlaceOf is the engine first in the queen's list when another engine
	// of hers answered for it (queen_engine_chain.go).
	InPlaceOf string `json:"i,omitempty"`
	// Thinking and Tools preserve the turn's reasoning trace and tool calls
	// so reopened conversations do not lose them once streaming finishes.
	Thinking   string                 `json:"th,omitempty"`
	ThinkingMs int64                  `json:"tms,omitempty"`
	Tools      []backend.ChatToolCall `json:"tl,omitempty"`
}

const (
	turnThinkingMax = 32 * 1024
	turnToolsMax    = 40
	turnToolOutMax  = 2048
)

// turnWork records a turn's reasoning text and tool calls while it streams,
// producing a compact snapshot for turn-times persistence when the turn ends.
type turnWork struct {
	mu            sync.Mutex
	thinking      strings.Builder
	thinkingStart time.Time
	thinkingMs    int64
	tools         []backend.ChatToolCall
}

func (w *turnWork) addThinking(chunk string) {
	if chunk == "" {
		return
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.thinkingStart.IsZero() {
		w.thinkingStart = time.Now()
	}
	if w.thinking.Len() < turnThinkingMax {
		rem := turnThinkingMax - w.thinking.Len()
		if len(chunk) > rem {
			chunk = chunk[:rem]
		}
		w.thinking.WriteString(chunk)
	}
}

func (w *turnWork) noteAnswer() {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.thinkingMs == 0 && !w.thinkingStart.IsZero() {
		ms := time.Since(w.thinkingStart).Milliseconds()
		if ms < 100 {
			ms = 100
		}
		w.thinkingMs = ms
	}
}

func (w *turnWork) addTool(tool, detail string) {
	tool = strings.TrimSpace(tool)
	if tool == "" {
		return
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if len(w.tools) >= turnToolsMax {
		return
	}
	w.tools = append(w.tools, backend.ChatToolCall{
		Tool:   tool,
		Detail: cliClip(strings.TrimSpace(detail), 400),
	})
}

func (w *turnWork) addResult(tool, output string, failed bool) {
	w.mu.Lock()
	defer w.mu.Unlock()
	out := cliClip(strings.TrimSpace(output), turnToolOutMax)
	for i := len(w.tools) - 1; i >= 0; i-- {
		if w.tools[i].Output == "" && !w.tools[i].Failed && (tool == "" || w.tools[i].Tool == tool) {
			w.tools[i].Output = out
			w.tools[i].Failed = failed
			return
		}
	}
}

func (w *turnWork) snapshot() (thinking string, thinkingMs int64, tools []backend.ChatToolCall) {
	w.mu.Lock()
	defer w.mu.Unlock()
	thinking = strings.TrimSpace(w.thinking.String())
	thinkingMs = w.thinkingMs
	if thinkingMs == 0 && !w.thinkingStart.IsZero() && thinking != "" {
		ms := time.Since(w.thinkingStart).Milliseconds()
		if ms < 100 {
			ms = 100
		}
		thinkingMs = ms
	}
	if len(w.tools) > 0 {
		tools = append([]backend.ChatToolCall(nil), w.tools...)
	}
	return thinking, thinkingMs, tools
}

var turnTimesMu sync.Mutex

func turnTimesPath(sessionID string) string {
	sum := sha256.Sum256([]byte(sessionID))
	return filepath.Join(backend.DataDir(), "turn-times", hex.EncodeToString(sum[:12])+".jsonl")
}

func askHash(text string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(text)))
	return hex.EncodeToString(sum[:8])
}

// recordTurnTime notes one finished turn. Failing to write it loses a
// timestamp, never the turn, so errors are dropped.
func recordTurnTime(sessionID, ask string, at time.Time, elapsed time.Duration) {
	recordTurnTimeBy(sessionID, ask, at, elapsed, turnBy{})
}

// recordTurnTimeBy is recordTurnTime with who answered.
func recordTurnTimeBy(sessionID, ask string, at time.Time, elapsed time.Duration, by turnBy) {
	line, err := json.Marshal(turnTime{Hash: askHash(ask), At: at.UTC(), ElapsedMs: elapsed.Milliseconds(), turnBy: by})
	if err != nil {
		return
	}
	turnTimesMu.Lock()
	defer turnTimesMu.Unlock()
	p := turnTimesPath(sessionID)
	if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
		return
	}
	f, err := os.OpenFile(p, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	defer func() { _ = f.Close() }()
	_, _ = f.Write(append(line, '\n'))
}

func readTurnTimes(sessionID string) []turnTime {
	turnTimesMu.Lock()
	defer turnTimesMu.Unlock()
	f, err := os.Open(turnTimesPath(sessionID))
	if err != nil {
		return nil
	}
	defer func() { _ = f.Close() }()
	var out []turnTime
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 64*1024), 4*1024*1024)
	for sc.Scan() {
		var t turnTime
		if json.Unmarshal(sc.Bytes(), &t) == nil {
			out = append(out, t)
		}
	}
	return out
}

// withTurnTimes stamps each ask with when it was made and the answer after it
// with when it came and how long it took. Records are matched in order, so the
// same question asked twice gets each its own time.
func withTurnTimes(sessionID string, turns []backend.ChatTurn) []backend.ChatTurn {
	times := readTurnTimes(sessionID)
	if len(times) == 0 {
		return turns
	}
	next := 0
	var open *turnTime
	for i := range turns {
		t := &turns[i]
		if t.Kind != "" {
			continue
		}
		switch t.Role {
		case "user":
			open = nil
			h := askHash(t.Content)
			for j := next; j < len(times); j++ {
				if times[j].Hash == h {
					t.At = times[j].At.Format(time.RFC3339)
					open, next = &times[j], j+1
					break
				}
			}
		case "assistant":
			if open != nil {
				t.At = open.At.Add(time.Duration(open.ElapsedMs) * time.Millisecond).Format(time.RFC3339)
				t.ElapsedMs = open.ElapsedMs
				t.Engine, t.CostUSD, t.StandInFor = open.Engine, open.CostUSD, open.StoodInFor
				t.Thinking, t.ThinkingMs, t.Tools = open.Thinking, open.ThinkingMs, open.Tools
				if open.StoodInFor != "" {
					t.Content = standInNote(open.StoodInFor) + t.Content
				} else if open.InPlaceOf != "" && open.Engine != "" {
					t.Content = inPlaceNote(open.InPlaceOf, open.Engine) + t.Content
				}
				open = nil
			}
		}
	}
	return turns
}
