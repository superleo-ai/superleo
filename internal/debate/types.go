package debate

import (
	"strings"
	"time"
)

// Request starts a debate.
type Request struct {
	Topic string `json:"topic"`
	Cwd   string `json:"cwd"`
	// Agents are the two CLIs, default claude and codex; Models, if given,
	// is one model per agent in the same order.
	Agents []string `json:"agents"`
	Models []string `json:"models"`
	// Rounds of review, 1 to 3, default 2.
	Rounds int `json:"rounds"`
	// Judge is "queen" (the queen's engine, the default), or a CLI.
	Judge string `json:"judge"`
}

// Stance is one AGREE / DISAGREE / REVISED line of a review.
type Stance struct {
	Kind string `json:"kind"` // agree, disagree, revised
	Text string `json:"text"`
}

// Step is one agent's turn in one phase.
type Step struct {
	ID    string `json:"id"`
	Phase string `json:"phase"` // position, review, conclusion
	// Round is 0 for the position and the conclusion, 1.. for reviews.
	Round int    `json:"round"`
	Agent string `json:"agent"`
	// Side is which of the two agents this is, 0 or 1: two agents may be the
	// same CLI.
	Side     int        `json:"side"`
	Run      string     `json:"run,omitempty"`
	State    string     `json:"state"` // running, done, failed, cancelled
	Started  time.Time  `json:"started"`
	Ended    *time.Time `json:"ended,omitempty"`
	In       int        `json:"in"`
	Out      int        `json:"out"`
	CostUSD  float64    `json:"costUsd"`
	Text     string     `json:"text,omitempty"`
	Stances  []Stance   `json:"stances,omitempty"`
	Error    string     `json:"error,omitempty"`
	ReadOnly bool       `json:"readOnly"` // enforced by the CLI, not only asked for
}

// Disagreement is one point they still differ on, and who is right.
type Disagreement struct {
	Text string `json:"text"`
	// Who is the agent the judge found right, or "unresolved", or "" if the
	// judge named no one.
	Who string `json:"who,omitempty"`
}

// Conclusion is the judge's answer, parsed.
type Conclusion struct {
	Verdict       string         `json:"verdict"`
	Agreed        []string       `json:"agreed"`
	Disagreements []Disagreement `json:"disagreements"`
	NextSteps     []string       `json:"nextSteps"`
	Raw           string         `json:"raw"`
	Judge         string         `json:"judge"`
}

// Debate is one debate with everything said.
type Debate struct {
	ID         string   `json:"id"`
	Topic      string   `json:"topic"`
	Cwd        string   `json:"cwd"`
	Agents     []string `json:"agents"`
	Models     []string `json:"models,omitempty"`
	Rounds     int      `json:"rounds"`
	Judge      string   `json:"judge"`      // as asked: "queen" or a CLI
	JudgeAgent string   `json:"judgeAgent"` // the CLI that judges
	// State is running, done, failed or cancelled.
	State      string      `json:"state"`
	Steps      []Step      `json:"steps"`
	Conclusion *Conclusion `json:"conclusion,omitempty"`
	// Reviews are the implement -> review tracks started from the conclusion.
	Reviews []string   `json:"reviews,omitempty"`
	Started time.Time  `json:"started"`
	Ended   *time.Time `json:"ended,omitempty"`
	Error   string     `json:"error,omitempty"`
}

// ReviewFinding is one problem the reviewer named.
type ReviewFinding struct {
	File string `json:"file,omitempty"`
	Line int    `json:"line,omitempty"`
	Text string `json:"text"`
}

// DiffStat is how much a change touched.
type DiffStat struct {
	Files int      `json:"files"`
	Add   int      `json:"add"`
	Del   int      `json:"del"`
	Paths []string `json:"paths,omitempty"`
}

// ReviewStep is one run in the track: the implementation, a review, or a fix.
type ReviewStep struct {
	ID    string `json:"id"`
	Kind  string `json:"kind"` // implement, review, fix
	Cycle int    `json:"cycle"`
	Agent string `json:"agent"`
	Run   string `json:"run,omitempty"`
	// State is pending, running, done, failed or cancelled.
	State    string          `json:"state"`
	Started  time.Time       `json:"started"`
	Ended    *time.Time      `json:"ended,omitempty"`
	In       int             `json:"in"`
	Out      int             `json:"out"`
	CostUSD  float64         `json:"costUsd"`
	Text     string          `json:"text,omitempty"`
	Verdict  string          `json:"verdict,omitempty"` // APPROVE or CHANGES, on a review
	Findings []ReviewFinding `json:"findings,omitempty"`
	Diff     *DiffStat       `json:"diff,omitempty"`
	Error    string          `json:"error,omitempty"`
}

// ImplementReview is one implement -> cross-review track.
type ImplementReview struct {
	ID          string `json:"id"`
	Cwd         string `json:"cwd"`
	Prompt      string `json:"prompt"`
	Implementer string `json:"implementer"`
	Reviewer    string `json:"reviewer"`
	Cycles      int    `json:"cycles"`
	// Debate and FromRun say what started it: a debate's conclusion, or a
	// finished run whose changes are reviewed.
	Debate  string `json:"debate,omitempty"`
	FromRun string `json:"fromRun,omitempty"`
	// Base is the working-tree snapshot (a git tree) before the change, Head
	// the one the last review read; BaseHead is the commit at the start.
	Base     string `json:"base,omitempty"`
	BaseHead string `json:"baseHead,omitempty"`
	Head     string `json:"head,omitempty"`
	// State is running, approved, changes (changes left), failed or cancelled.
	State   string       `json:"state"`
	Steps   []ReviewStep `json:"steps"`
	Started time.Time    `json:"started"`
	Ended   *time.Time   `json:"ended,omitempty"`
	Error   string       `json:"error,omitempty"`
}

// ImplementReviewRequest starts a track. Give Prompt to have Implementer do
// it first, or FromRun to review what a finished run already changed.
type ImplementReviewRequest struct {
	Cwd         string `json:"cwd"`
	Prompt      string `json:"prompt"`
	Implementer string `json:"implementer"`
	Reviewer    string `json:"reviewer"`
	// Cycles is how many times the findings go back for a fix: 0 reviews
	// only. Negative means the default, 2.
	Cycles  int    `json:"cycles"`
	Debate  string `json:"debate"`
	FromRun string `json:"fromRun"`
}

// CopyDebate returns a shallow copy of d with cloned Steps and Reviews slices.
func CopyDebate(d *Debate) Debate {
	c := *d
	c.Steps = append([]Step{}, d.Steps...)
	c.Reviews = append([]string{}, d.Reviews...)
	return c
}

// CopyReview returns a shallow copy of r with a cloned Steps slice.
func CopyReview(r *ImplementReview) ImplementReview {
	c := *r
	c.Steps = append([]ReviewStep{}, r.Steps...)
	return c
}

// HasDone reports whether any step in phase finished with non-empty text.
func HasDone(d *Debate, phase string) bool {
	for _, st := range d.Steps {
		if st.Phase == phase && st.State == "done" && strings.TrimSpace(st.Text) != "" {
			return true
		}
	}
	return false
}

// ModelFor returns the configured model for agent in d, or "".
func ModelFor(d *Debate, agent string) string {
	for i, ag := range d.Agents {
		if ag == agent && i < len(d.Models) {
			return d.Models[i]
		}
	}
	return ""
}

// LatestAnswer is the newest finished answer of one side.
func LatestAnswer(d *Debate, side int) string {
	for i := len(d.Steps) - 1; i >= 0; i-- {
		st := d.Steps[i]
		if st.Phase != "conclusion" && st.State == "done" && st.Side == side && strings.TrimSpace(st.Text) != "" {
			return st.Text
		}
	}
	return ""
}

// LatestRun is the newest run of one side, to continue its session from.
func LatestRun(d *Debate, side int) string {
	for i := len(d.Steps) - 1; i >= 0; i-- {
		st := d.Steps[i]
		if st.Phase != "conclusion" && st.Run != "" && st.Side == side {
			return st.Run
		}
	}
	return ""
}

func clip(s string, n int) string {
	if len(s) <= n {
		return s
	}
	cut := n
	for cut > 0 && (s[cut]&0xC0) == 0x80 {
		cut--
	}
	return s[:cut] + "…"
}
