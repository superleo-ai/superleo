package app

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/liliang-cn/superleo/internal/backend"
)

func TestParseSSHConfigHosts(t *testing.T) {
	dir := t.TempDir()
	cfg := filepath.Join(dir, "config")
	content := `
# comment
Host *
    ServerAliveInterval 60

Host github.com
    HostName github.com
    User git

Host air
    # MacBook Air via Tailscale
    HostName 100.70.229.18
    User liliang

Host devbox
    HostName 192.168.123.68
    User ops

Host gitlab.at.linbit.com
    HostName gitlab.at.linbit.com
`
	if err := os.WriteFile(cfg, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	hosts := parseSSHConfigHosts(cfg, map[string]bool{"air": true})
	if len(hosts) != 2 {
		t.Fatalf("expected 2 hosts (air, devbox), got %+v", hosts)
	}
	if hosts[0].Alias != "air" || !hosts[0].AlreadyLinked || hosts[0].HostName != "100.70.229.18" {
		t.Fatalf("expected linked air first, got %+v", hosts[0])
	}
	if hosts[1].Alias != "devbox" || hosts[1].AlreadyLinked || hosts[1].User != "ops" {
		t.Fatalf("expected devbox second, got %+v", hosts[1])
	}
}

func TestClassifyJoinIP(t *testing.T) {
	k, lbl := classifyJoinIP("100.70.31.57")
	if k != "tailscale" || lbl == "" {
		t.Fatalf("expected tailscale for 100.70.31.57, got %q %q", k, lbl)
	}
	k2, _ := classifyJoinIP("192.168.123.123")
	if k2 != "lan" {
		t.Fatalf("expected lan for 192.168.123.123, got %q", k2)
	}
}

func TestParseSSHProbeOutput(t *testing.T) {
	sample := `OS=darwin
ARCH=arm64
HOST=Air
HOME=/Users/liliang
HAS_SUPERLEO=1
ALREADY_JOINED=1
ROOT=/Users/liliang/Things/dev
CLI=claude	/Users/liliang/.local/bin/claude	1	2.1.358 (Claude Code)
CLI=codex	/Users/liliang/.local/bin/codex	1	codex-cli 0.180.0
SETTINGS_START
{"external_agents":{"disabled":["codex"]}}
SETTINGS_END
`
	p := parseSSHProbeOutput("air", sample, []JoinEndpoint{
		{IP: "100.70.31.57", URL: "http://100.70.31.57:43781", Kind: "tailscale", Label: "Tailscale"},
	})
	if p.OS != "darwin" || p.Arch != "arm64" || p.SuggestedName != "air" || !p.AlreadyJoined {
		t.Fatalf("unexpected probe: %+v", p)
	}
	if p.SuggestedCore != "http://100.70.31.57:43781" {
		t.Fatalf("unexpected suggestedCore: %q", p.SuggestedCore)
	}
	if len(p.CLIs) != 2 {
		t.Fatalf("expected 2 CLIs, got %+v", p.CLIs)
	}
	if p.CLIs[0].ID != "claude" || !p.CLIs[0].Enabled || !p.CLIs[0].SignedIn {
		t.Fatalf("expected claude enabled+signedIn: %+v", p.CLIs[0])
	}
	if p.CLIs[1].ID != "codex" || p.CLIs[1].Enabled {
		t.Fatalf("expected codex disabled from settings.json: %+v", p.CLIs[1])
	}
}

func TestSetCodingToolEnabled(t *testing.T) {
	home := t.TempDir()
	t.Setenv("SUPERLEO_HOME", home)
	a := NewApp()
	a.settings = &backend.Settings{
		WorkspaceDir: filepath.Join(home, "ws"),
		ExternalAgents: backend.ExternalAgents{
			Enabled:  true,
			Disabled: []string{"agy"},
		},
	}
	if err := a.settings.Save(); err != nil {
		t.Fatal(err)
	}
	if _, err := a.SetCodingToolEnabled("agy", true); err != nil {
		t.Fatalf("enable agy: %v", err)
	}
	for _, d := range a.GetSettings().ExternalAgents.Disabled {
		if d == "agy" {
			t.Fatalf("expected agy removed from disabled")
		}
	}
	if _, err := a.SetCodingToolEnabled("agy", false); err != nil {
		t.Fatalf("disable agy: %v", err)
	}
	found := false
	for _, d := range a.GetSettings().ExternalAgents.Disabled {
		if d == "agy" {
			found = true
		}
	}
	if !found {
		t.Fatalf("expected agy in disabled")
	}
}

func TestSyncClaudeSessionFilesAndInProgressTurns(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("CLAUDE_CONFIG_DIR", filepath.Join(home, ".claude"))
	sessDir := filepath.Join(home, ".claude", "sessions")
	if err := os.MkdirAll(sessDir, 0o700); err != nil {
		t.Fatal(err)
	}
	meta := `{"pid":4126,"sessionId":"71eb0bd9-ca4c-44b8-99d4-900772bf7e32","cwd":"/Users/me/dev/qi","startedAt":1798631995186,"status":"busy"}`
	if err := os.WriteFile(filepath.Join(sessDir, "4126.json"), []byte(meta), 0o600); err != nil {
		t.Fatal(err)
	}
	got, ok := readClaudeSessionFile(4126)
	if !ok || got.SessionID != "71eb0bd9-ca4c-44b8-99d4-900772bf7e32" || got.Status != "busy" {
		t.Fatalf("unexpected claude session meta: %+v ok=%v", got, ok)
	}

	// codingFromThread strips ".air" suffix from remote agent names so With & Agent match terminal sessions.
	now := time.Now()
	c := codingFromThread("th-1", []CLIRun{{
		ID: "run-1", Thread: "th-1", Agent: "claude.air", Remote: "air",
		Prompt: "check tests", State: "done", Summary: "ok", Started: now,
	}})
	if c.With != "coding:claude" || c.Agent != "claude" || c.Machine != "air" {
		t.Fatalf("expected normalized remote coding conv, got %+v", c)
	}

	// logTurns keeps trailing in-progress tool steps when Claude hasn't finished its turn text yet.
	turns := logTurns([]CLIRunEvent{
		{Kind: "you", Text: "run tests", At: now},
		{Kind: "tool", Tool: "Bash", Detail: "go test ./...", At: now.Add(time.Second)},
	})
	if len(turns) != 2 || turns[1].Role != "assistant" || len(turns[1].Steps) != 1 || turns[1].Steps[0] != "Bash go test ./..." {
		t.Fatalf("expected trailing live tool turn, got %+v", turns)
	}
}
