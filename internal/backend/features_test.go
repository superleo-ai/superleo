package backend

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Personal modules (wellbeing, finance, pet) are off until opted in via
// FeaturesOn; browser, desktop control and coding follow their own settings.
func TestFeaturesDefaultsAndSwitching(t *testing.T) {
	t.Setenv("SUPERLEO_BROWSER_MODE", "")
	t.Setenv("SUPERLEO_DESKTOP", "")
	s := &Settings{}
	got := s.Features()
	if got[FeatureBrowser] || got[FeatureDesktop] || got[FeatureWellbeing] || got[FeatureFinance] || got[FeaturePet] {
		t.Fatalf("defaults should be off: %v", got)
	}
	s.SetFeature(FeatureFinance, true)
	s.SetFeature(FeatureFinance, true)
	if len(s.FeaturesOn) != 1 || !s.FeatureOn(FeatureFinance) {
		t.Fatalf("finance on: %v", s.FeaturesOn)
	}
	s.SetFeature(FeaturePet, true)
	if !s.FeatureOn(FeaturePet) || len(s.FeaturesOn) != 2 {
		t.Fatalf("pet on: %v", s.FeaturesOn)
	}
	s.SetFeature(FeatureFinance, false)
	s.SetFeature(FeaturePet, false)
	if s.FeaturesOn != nil {
		t.Fatalf("all opt-in off: %v", s.FeaturesOn)
	}
	s.SetFeature(FeatureBrowser, true)
	if s.BrowserMode != BrowserModeOwn {
		t.Fatalf("browser on with no history: %q", s.BrowserMode)
	}
	s.BrowserLastMode = BrowserModeChrome
	s.SetFeature(FeatureBrowser, false)
	s.SetFeature(FeatureBrowser, true)
	if s.BrowserMode != BrowserModeChrome {
		t.Fatalf("browser on again: %q", s.BrowserMode)
	}
	// Coding is the coding agents' own switch, so the two never disagree.
	if s.FeatureOn(FeatureCoding) {
		t.Fatal("coding on with no coding agents enabled")
	}
	s.SetFeature(FeatureCoding, true)
	if !s.ExternalAgents.Enabled || !s.Features()[FeatureCoding] {
		t.Fatalf("coding on: %v", s.ExternalAgents)
	}
	s.SetFeature(FeatureCoding, false)
	if s.ExternalAgents.Enabled {
		t.Fatal("coding off left the coding agents on")
	}
	if s.SetFeature("nope", true) {
		t.Fatal("an unknown feature was taken")
	}
}

// A feature switched off takes its MCP server out of what agent-go reads,
// and out of every lookup that finds it.
func TestSwitchedOffServerIsNotMounted(t *testing.T) {
	t.Setenv("SUPERLEO_HOME", t.TempDir())
	src := filepath.Join(t.TempDir(), "mcpServers.json")
	raw := `{"mcpServers":{"finance":{"type":"http","url":"http://f/mcp"},"vita":{"type":"http","url":"http://v/mcp"},"noted":{"type":"http","url":"http://n/mcp"}}}`
	if err := os.WriteFile(src, []byte(raw), 0o600); err != nil {
		t.Fatal(err)
	}
	lookup := func(string) (string, bool) { return "", false }
	t.Cleanup(func() { applyFeatures(&Settings{}) })

	// Default settings have wellbeing and finance off: only noted stays mounted.
	applyFeatures(&Settings{})
	got, err := resolveMCPConfig(src, lookup)
	if err != nil || got == src {
		t.Fatalf("defaults should filter finance and vita: %q, %v", got, err)
	}
	if _, _, _, ok := findMCPServer([]string{src}, FinanceServer, lookup); ok {
		t.Fatal("finance found while off by default")
	}
	if _, _, _, ok := findMCPServer([]string{src}, VitaServer, lookup); ok {
		t.Fatal("vita found while off by default")
	}

	// Switching both on mounts the original config unmodified.
	applyFeatures(&Settings{FeaturesOn: []string{FeatureWellbeing, FeatureFinance}})
	if got, err := resolveMCPConfig(src, lookup); err != nil || got != src {
		t.Fatalf("all on, the file is read as is: %q, %v", got, err)
	}

	// Only wellbeing on keeps vita and noted, filters finance.
	applyFeatures(&Settings{FeaturesOn: []string{FeatureWellbeing}})
	got, err = resolveMCPConfig(src, lookup)
	if err != nil || got == src {
		t.Fatalf("finance off: %q, %v", got, err)
	}
	b, _ := os.ReadFile(got)
	if strings.Contains(string(b), `"finance"`) || !strings.Contains(string(b), `"vita"`) || !strings.Contains(string(b), `"noted"`) {
		t.Fatalf("resolved: %s", b)
	}
	if _, _, _, ok := findMCPServer([]string{src}, FinanceServer, lookup); ok {
		t.Fatal("finance found while off")
	}
	if _, _, _, ok := findMCPServer([]string{src}, VitaServer, lookup); !ok {
		t.Fatal("vita not found while on")
	}
}
