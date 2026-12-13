package app

import (
	"context"
	"maps"
	"os"
	"os/exec"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/liliang-cn/agentexec"
)

// installedCLIs is agentexec.Discover, remembered.
//
// Discover runs every CLI's --version one after another — 1.9s for the eleven
// on the Mac — and that was paid before the reply to every message addressed
// to an agent and every turn the queen engine took. What is installed changes
// about never between two messages, so an answer older than a minute is still
// handed out at once and refreshed behind it. Changed overrides (a settings
// save) are the one case that waits for a fresh look.
func installedCLIs(overrides map[string]string) []agentexec.Installed {
	// Looked for on the login shell's PATH, not launchd's: right after the
	// app starts, firstRun may still be asking the shell, and a search made
	// before it finds no codex and keeps that answer for a minute.
	loginPath.Do(usePathOfLoginShell)
	all := clis.get(overrides)
	out := make([]agentexec.Installed, 0, len(all))
	for _, c := range all {
		if !retiredCLIs[c.Name] {
			out = append(out, c)
		}
	}
	return out
}

// retiredCLIs are coding CLIs SuperLeo no longer offers, installed or not:
// the Gemini CLI went with Gemini (Antigravity is Google's sign-in now).
var retiredCLIs = map[string]bool{"gemini": true}

var clis = &cliDiscovery{discover: discoverAgents}

const cliDiscoveryFresh = time.Minute

type cliDiscovery struct {
	discover func(map[string]string) []agentexec.Installed

	mu         sync.Mutex
	key        string
	at         time.Time
	list       []agentexec.Installed
	known      bool
	refreshing bool
}

func (d *cliDiscovery) get(overrides map[string]string) []agentexec.Installed {
	key := overridesKey(overrides)
	d.mu.Lock()
	if d.known && d.key == key {
		list := d.list
		if time.Since(d.at) > cliDiscoveryFresh && !d.refreshing {
			d.refreshing = true
			go d.refresh(key, maps.Clone(overrides))
		}
		d.mu.Unlock()
		return list
	}
	d.mu.Unlock()
	list := d.discover(overrides)
	d.store(key, list)
	return list
}

func (d *cliDiscovery) refresh(key string, overrides map[string]string) {
	list := d.discover(overrides)
	d.mu.Lock()
	d.refreshing = false
	d.mu.Unlock()
	d.store(key, list)
}

func (d *cliDiscovery) store(key string, list []agentexec.Installed) {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.key, d.list, d.at, d.known = key, list, time.Now(), true
}

func overridesKey(overrides map[string]string) string {
	var b strings.Builder
	for _, name := range slices.Sorted(maps.Keys(overrides)) {
		b.WriteString(name + "=" + overrides[name] + "\n")
	}
	return b.String()
}

// discoverAgents is agentexec.Discover plus Grok. agentexec drops a name it
// has no dialect for, and it has none for Grok: Grok is driven over ACP
// (cli_acp.go), not by that library.
func discoverAgents(overrides map[string]string) []agentexec.Installed {
	return appendGrok(agentexec.Discover(overrides), overrides)
}

func appendGrok(found []agentexec.Installed, overrides map[string]string) []agentexec.Installed {
	for _, c := range found {
		if c.Name == "grok" {
			return found
		}
	}
	bin := strings.TrimSpace(overrides["grok"])
	if bin == "" {
		p, err := exec.LookPath("grok")
		if err != nil {
			return found
		}
		bin = p
	}
	st, err := os.Stat(bin)
	if err != nil || st.IsDir() {
		return found
	}
	return append(found, agentexec.Installed{
		Name: "grok", Binary: bin, Version: grokVersion(bin), Streaming: true, Resume: true,
	})
}

// grokVersion asks the binary. An empty answer still lists it: a version
// that could not be read is not the same as a binary that is not there.
func grokVersion(bin string) string {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, bin, "--version").Output()
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(out))
}
