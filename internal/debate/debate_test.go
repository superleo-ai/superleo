package debate

import (
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/liliang-cn/agentexec"
)

func TestParseConclusionSplitsFourSections(t *testing.T) {
	text := "Some preamble.\n\n## Verdict\nThe cache is not thread-safe: `items` is a plain map.\n\n## Agreed\n- Get and Set touch `items` without a lock (cache.go:21,31)\n- `hits++` in Get is a write on a read path\n\n## Disagreements\n- Whether Hits() races | right: codex | it reads hits unguarded (cache.go:35)\n- Does expiry matter? **right: unresolved** neither checked the clock\n- Should this be sync.Map — Right: Claude — a mutex is simpler\n\n## Next steps\n1. Add a sync.RWMutex to Cache\n2. Take the write lock in Get because of `hits++`\n   (that is a write)\n"
	c := ParseConclusion(text, []string{"claude", "codex"})
	if !strings.HasPrefix(c.Verdict, "The cache is not thread-safe") {
		t.Fatalf("verdict %q", c.Verdict)
	}
	if len(c.Agreed) != 2 || !strings.Contains(c.Agreed[1], "hits++") {
		t.Fatalf("agreed %q", c.Agreed)
	}
	if len(c.Disagreements) != 3 {
		t.Fatalf("disagreements %+v", c.Disagreements)
	}
	if d := c.Disagreements[0]; d.Who != "codex" || !strings.HasPrefix(d.Text, "Whether Hits() races") || strings.Contains(d.Text, "right:") {
		t.Fatalf("first %+v", d)
	}
	if c.Disagreements[1].Who != "unresolved" {
		t.Fatalf("second %+v", c.Disagreements[1])
	}
	if c.Disagreements[2].Who != "claude" {
		t.Fatalf("third %+v", c.Disagreements[2])
	}
	if len(c.NextSteps) != 2 || !strings.Contains(c.NextSteps[1], "(that is a write)") {
		t.Fatalf("next %q", c.NextSteps)
	}
}

func TestParseStances(t *testing.T) {
	got := ParseStances("I checked it.\n\nAGREE: the map is unguarded\n- DISAGREE: Hits is safe because it is atomic\n**REVISED:** it is unsafe in three places\nagree me later\nAGREE:\n")
	if len(got) != 3 || got[0].Kind != "agree" || got[1].Kind != "disagree" || got[2].Kind != "revised" || got[2].Text != "it is unsafe in three places" {
		t.Fatalf("%+v", got)
	}
}

func TestParseVerdictAndFindings(t *testing.T) {
	v, f := ParseVerdict("Looked fine at first.\nVERDICT: CHANGES\n- cache.go:21 — Get still reads the map without the lock\n- `cache.go:31-33` — Set holds the lock too long\n- no file here, just a remark\n")
	if v != "CHANGES" || len(f) != 3 {
		t.Fatalf("%q %+v", v, f)
	}
	if f[0].File != "cache.go" || f[0].Line != 21 || f[0].Text != "Get still reads the map without the lock" {
		t.Fatalf("%+v", f[0])
	}
	if f[1].File != "cache.go" || f[1].Line != 31 {
		t.Fatalf("%+v", f[1])
	}
	if f[2].File != "" || f[2].Text != "no file here, just a remark" {
		t.Fatalf("%+v", f[2])
	}
	if v, f := ParseVerdict("**VERDICT: APPROVE**\n- nit: none"); v != "APPROVE" || len(f) != 0 {
		t.Fatalf("%q %+v", v, f)
	}
	if v, _ := ParseVerdict("I think it is fine."); v != "" {
		t.Fatalf("a verdict was invented: %q", v)
	}
	if v, _ := ParseVerdict("Format: VERDICT: APPROVE or VERDICT: CHANGES\n\nVERDICT: CHANGES\n- a.go:1 — x"); v != "CHANGES" {
		t.Fatalf("%q", v)
	}
}

func TestCLIReadOnlyArgs(t *testing.T) {
	c := agentexec.Request{PermissionMode: agentexec.PermissionBypass}
	CLIReadOnlyArgs(&c, "claude")
	if c.PermissionMode != agentexec.PermissionDefault || !strings.Contains(strings.Join(c.ExtraArgs, " "), "--permission-mode plan") ||
		!strings.Contains(strings.Join(c.ExtraArgs, " "), "--disallowedTools=Edit,Write,MultiEdit,NotebookEdit") {
		t.Fatalf("claude %+v", c)
	}
	x := agentexec.Request{PermissionMode: agentexec.PermissionBypass}
	CLIReadOnlyArgs(&x, "codex")
	if !x.Sandbox || !strings.Contains(strings.Join(x.ExtraArgs, " "), `sandbox_mode="read-only"`) {
		t.Fatalf("codex %+v", x)
	}
	o := agentexec.Request{PermissionMode: agentexec.PermissionBypass}
	CLIReadOnlyArgs(&o, "pi")
	if len(o.ExtraArgs) != 0 || CLICanBeReadOnly("pi") {
		t.Fatalf("pi %+v", o)
	}
	if !strings.Contains(ReadOnlyNote("pi"), "only guard") || strings.Contains(ReadOnlyNote("claude"), "only guard") {
		t.Fatal("the prompt does not say which CLIs cannot be locked")
	}
}

func TestStorePersistsAndCancelsInterruptedRuns(t *testing.T) {
	p := filepath.Join(t.TempDir(), "debates.json")
	s := NewStore(func() string { return p })
	s.Mu.Lock()
	s.Debates["d1"] = &Debate{ID: "d1", State: "running", Started: time.Now(), Steps: []Step{{ID: "s1", State: "running"}}}
	s.Reviews["r1"] = &ImplementReview{ID: "r1", State: "running", Started: time.Now(), Steps: []ReviewStep{{ID: "rs1", State: "running"}}}
	s.SaveLocked()
	s.Mu.Unlock()

	reloaded := NewStore(func() string { return p })
	if d := reloaded.Debates["d1"]; d == nil || d.State != "cancelled" || d.Steps[0].State != "cancelled" {
		t.Fatalf("reloaded debate %+v", d)
	}
	if r := reloaded.Reviews["r1"]; r == nil || r.State != "cancelled" || r.Steps[0].State != "cancelled" {
		t.Fatalf("reloaded review %+v", r)
	}
}
