package app

// First-class Coding Agent Fleet & 1-Click Onboarding ("Connect Coding Agents").
//
// Makes adding local CLIs, SSH-reachable Mac/Linux machines (like MacBook Air's
// Claude Code), and custom command agents a single-click workflow directly
// inside SuperLeo's Coding Workbench.

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/liliang-cn/superleo/internal/backend"
)

// FleetCLIInfo describes one local coding agent CLI (installed, disabled, or
// installable) for the Agent Fleet Hub.
type FleetCLIInfo struct {
	ID         string         `json:"id"`
	Name       string         `json:"name"`
	Kind       string         `json:"kind"` // builtin, found, custom, offer
	Installed  bool           `json:"installed"`
	Off        bool           `json:"off,omitempty"`
	Path       string         `json:"path,omitempty"`
	Override   string         `json:"override,omitempty"`
	Version    string         `json:"version,omitempty"`
	Model      string         `json:"model,omitempty"`
	Command    string         `json:"command,omitempty"`
	InstallCmd string         `json:"installCmd,omitempty"`
	Tried      *CodingToolTry `json:"tried,omitempty"`
}

// FleetMachine is a remote machine linked to this SuperLeo core via the native
// agent link.
type FleetMachine struct {
	Name        string    `json:"name"`
	Host        string    `json:"host"`
	OS          string    `json:"os"`
	Arch        string    `json:"arch"`
	Kind        string    `json:"kind"`
	Version     string    `json:"version,omitempty"`
	CLIs        []string  `json:"clis"`
	Working     int       `json:"working"`
	Idle        int       `json:"idle"`
	Online      bool      `json:"online"`
	ConnectedAt time.Time `json:"connectedAt,omitempty"`
	LastSeen    time.Time `json:"lastSeen,omitempty"`
}

// CodingSSHHost is an entry discovered from ~/.ssh/config for 1-click remote
// agent onboarding.
type CodingSSHHost struct {
	Alias         string `json:"alias"`
	HostName      string `json:"hostName,omitempty"`
	User          string `json:"user,omitempty"`
	AlreadyLinked bool   `json:"alreadyLinked,omitempty"`
}

// JoinEndpoint is a network address on this machine that remote machines can
// join, labeled cleanly (Tailscale vs LAN).
type JoinEndpoint struct {
	IP    string `json:"ip"`
	URL   string `json:"url"`
	Label string `json:"label"` // "Tailscale · works anywhere", "LAN"
	Kind  string `json:"kind"`  // tailscale, lan
}

// CodingFleetView is the unified snapshot rendered by the Agent Fleet Hub and
// used by the Coding Workbench to list every runnable local + remote agent.
type CodingFleetView struct {
	Enabled       bool            `json:"enabled"`
	HostName      string          `json:"hostName"`
	Local         []FleetCLIInfo  `json:"local"`
	Machines      []FleetMachine  `json:"machines"`
	SSHHosts      []CodingSSHHost `json:"sshHosts"`
	JoinEndpoints []JoinEndpoint  `json:"joinEndpoints"`
	DoorReady     bool            `json:"doorReady"`
	DoorError     string          `json:"doorError,omitempty"`
}

// SSHDetectedCLI is one coding CLI found during ProbeSSHMachine.
type SSHDetectedCLI struct {
	ID       string `json:"id"`
	Label    string `json:"label"`
	Path     string `json:"path"`
	Version  string `json:"version,omitempty"`
	SignedIn bool   `json:"signedIn,omitempty"`
	Enabled  bool   `json:"enabled,omitempty"`
}

// SSHMachineProbe is the result of inspecting an SSH host before 1-click join.
type SSHMachineProbe struct {
	Host           string           `json:"host"`
	HostName       string           `json:"hostName"`
	SuggestedName  string           `json:"suggestedName"`
	OS             string           `json:"os"`
	Arch           string           `json:"arch"`
	CanDirectCopy  bool             `json:"canDirectCopy"`
	HasSuperLeo    bool             `json:"hasSuperLeo"`
	AlreadyJoined  bool             `json:"alreadyJoined"`
	CLIs           []SSHDetectedCLI `json:"clis"`
	SuggestedCore  string           `json:"suggestedCore"`
	SuggestedRoots []string         `json:"suggestedRoots"`
}

// SSHInstallRequest configures 1-click SSH installation & pairing of a remote
// machine's coding agents into this SuperLeo core.
type SSHInstallRequest struct {
	Host        string   `json:"host"`
	Name        string   `json:"name"`
	EnabledCLIs []string `json:"enabledClis"`
	Roots       []string `json:"roots"`
	CoreURL     string   `json:"coreUrl"`
}

// SSHInstallResult summarizes the outcome of InstallRemoteAgentSSH.
type SSHInstallResult struct {
	Name      string   `json:"name"`
	Host      string   `json:"host"`
	Connected bool     `json:"connected"`
	CLIs      []string `json:"clis"`
	Steps     []string `json:"steps"`
}

var cliInstallCommands = map[string]string{
	"claude":       "curl -fsSL https://claude.ai/install.sh | bash",
	"codex":        "npm install -g @openai/codex",
	"agy":          "Install Antigravity CLI (agy)",
	"grok":         "curl -fsSL https://grok.com/install.sh | sh",
	"cursor-agent": "curl https://cursor.com/install -fsS | bash",
	"opencode":     "brew install opencode",
	"pi":           "npm install -g @mariozechner/pi-coding-agent",
	"goose":        "brew install block/tap/goose",
	"copilot":      "brew install copilot-cli",
	"gemini":       "npm install -g @google/gemini-cli",
	"aider":        "uv tool install aider-chat",
	"qwen":         "npm install -g @qwen-code/qwen-code",
	"kimi":         "uv tool install kimi-cli",
	"hermes":       "curl -fsSL https://hermes.sh/install.sh | sh",
}

// knownSSHCLIs is the ordered set probed on remote machines via SSH.
var knownSSHCLIs = []string{
	"claude", "agy", "codex", "grok", "cursor-agent",
	"pi", "opencode", "goose", "copilot", "kimi", "aider", "qwen",
}

// CodingFleet returns the full live view of local coding CLIs, connected remote
// machines, discovered SSH hosts, and reachable join endpoints.
func (a *App) CodingFleet() CodingFleetView {
	tools := a.LocalCodingTools()
	ext := a.GetSettings().ExternalAgents
	offSet := map[string]bool{}
	for _, n := range ext.Disabled {
		offSet[strings.ToLower(strings.TrimSpace(n))] = true
	}

	local := make([]FleetCLIInfo, 0, len(tools.Tools)+len(tools.Offers))
	seen := map[string]bool{}

	for _, r := range tools.Tools {
		seen[r.ID] = true
		local = append(local, FleetCLIInfo{
			ID:         r.ID,
			Name:       r.Name,
			Kind:       r.Kind,
			Installed:  r.Installed,
			Off:        r.Off,
			Path:       r.Path,
			Override:   r.Override,
			Version:    r.Version,
			Model:      r.Model,
			Command:    r.Command,
			InstallCmd: cliInstallCommands[r.ID],
			Tried:      r.Tried,
		})
	}
	// Include disabled-but-installed discovered CLIs too so a developer can toggle
	// them back ON in 1 click!
	for _, c := range installedCLIs(ext.Binaries) {
		if seen[c.Name] {
			continue
		}
		seen[c.Name] = true
		label := agentLabel(c.Name)
		if p, ok := backend.PresetByID(c.Name); ok && label == c.Name {
			label = p.Label
		}
		local = append(local, FleetCLIInfo{
			ID:         c.Name,
			Name:       label,
			Kind:       "found",
			Installed:  true,
			Off:        offSet[c.Name],
			Path:       c.Binary,
			Override:   strings.TrimSpace(ext.Binaries[c.Name]),
			Version:    c.Version,
			Model:      ext.Model(c.Name),
			InstallCmd: cliInstallCommands[c.Name],
			Tried:      lastTry(c.Name),
		})
	}
	// Remaining uninstalled presets so developers know what else they can install.
	for _, o := range tools.Offers {
		if seen[o.ID] {
			continue
		}
		seen[o.ID] = true
		local = append(local, FleetCLIInfo{
			ID:         o.ID,
			Name:       o.Label,
			Kind:       "offer",
			Installed:  o.Found,
			Off:        offSet[o.ID],
			Path:       o.Path,
			Command:    o.Command,
			InstallCmd: cliInstallCommands[o.ID],
		})
	}

	// Sort: active installed first, then disabled installed, then uninstalled.
	sort.SliceStable(local, func(i, j int) bool {
		rank := func(x FleetCLIInfo) int {
			if x.Installed && !x.Off {
				return 0
			}
			if x.Installed && x.Off {
				return 1
			}
			return 2
		}
		ri, rj := rank(local[i]), rank(local[j])
		if ri != rj {
			return ri < rj
		}
		return strings.ToLower(local[i].Name) < strings.ToLower(local[j].Name)
	})

	linked := a.LinkedAgents()
	linkedNames := map[string]bool{}
	machines := make([]FleetMachine, 0, len(linked))
	for _, l := range linked {
		linkedNames[strings.ToLower(l.Name)] = true
		if l.Host != "" {
			linkedNames[strings.ToLower(strings.Split(l.Host, ".")[0])] = true
		}
		working, idle := 0, 0
		for _, act := range l.CLIActivity {
			working += act.Working
			idle += act.Idle
		}
		clis := append([]string(nil), l.CLIs...)
		if clis == nil {
			clis = []string{}
		}
		machines = append(machines, FleetMachine{
			Name:        l.Name,
			Host:        l.Host,
			OS:          l.OS,
			Arch:        l.Arch,
			Kind:        l.Kind,
			Version:     l.Version,
			CLIs:        clis,
			Working:     working,
			Idle:        idle,
			Online:      true,
			ConnectedAt: l.Connected,
			LastSeen:    l.LastSeen,
		})
	}
	sort.Slice(machines, func(i, j int) bool { return machines[i].Name < machines[j].Name })

	sshHosts := parseSSHConfigHosts(filepath.Join(cliExpandHome("~"), ".ssh", "config"), linkedNames)

	claimPort, linkPort, doorErr := a.agentDoor.get()
	endpoints := []JoinEndpoint{}
	if claimPort > 0 && linkPort > 0 {
		for _, ip := range reachableAddrs() {
			kind, label := classifyJoinIP(ip)
			endpoints = append(endpoints, JoinEndpoint{
				IP:    ip,
				URL:   fmt.Sprintf("http://%s", net.JoinHostPort(ip, fmt.Sprint(claimPort))),
				Label: label,
				Kind:  kind,
			})
		}
		// Put Tailscale first since it works both at home and on the road.
		sort.SliceStable(endpoints, func(i, j int) bool {
			if endpoints[i].Kind != endpoints[j].Kind {
				return endpoints[i].Kind == "tailscale"
			}
			return endpoints[i].IP < endpoints[j].IP
		})
	}

	hostName, _ := os.Hostname()
	hostName = strings.Split(hostName, ".")[0]

	return CodingFleetView{
		Enabled:       tools.Enabled,
		HostName:      hostName,
		Local:         local,
		Machines:      machines,
		SSHHosts:      sshHosts,
		JoinEndpoints: endpoints,
		DoorReady:     claimPort > 0 && linkPort > 0,
		DoorError:     doorErr,
	}
}

func classifyJoinIP(ip string) (kind, label string) {
	parsed := net.ParseIP(ip)
	if parsed != nil {
		if v4 := parsed.To4(); v4 != nil && v4[0] == 100 && v4[1] >= 64 && v4[1] <= 127 {
			return "tailscale", "Tailscale · works anywhere"
		}
	}
	return "lan", "LAN · local network"
}

// parseSSHConfigHosts reads ~/.ssh/config and returns candidate interactive
// machine aliases (filtering out wildcards, git forges, and proxy aliases).
func parseSSHConfigHosts(path string, linkedNames map[string]bool) []CodingSSHHost {
	f, err := os.Open(path)
	if err != nil {
		return []CodingSSHHost{}
	}
	defer f.Close()

	var hosts []CodingSSHHost
	var curIdxs []int
	seen := map[string]bool{}

	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if idx := strings.Index(line, "#"); idx >= 0 {
			line = strings.TrimSpace(line[:idx])
		}
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		key := strings.ToLower(fields[0])
		switch key {
		case "host":
			curIdxs = nil
			for _, alias := range fields[1:] {
				if strings.ContainsAny(alias, "*?!") || seen[alias] {
					continue
				}
				la := strings.ToLower(alias)
				if strings.Contains(la, "github") || strings.Contains(la, "gitlab") || strings.Contains(la, "bitbucket") {
					continue
				}
				seen[alias] = true
				hosts = append(hosts, CodingSSHHost{
					Alias:         alias,
					AlreadyLinked: linkedNames[la],
				})
				curIdxs = append(curIdxs, len(hosts)-1)
			}
		case "hostname":
			for _, idx := range curIdxs {
				if hosts[idx].HostName == "" {
					hosts[idx].HostName = fields[1]
				}
			}
		case "user":
			for _, idx := range curIdxs {
				if hosts[idx].User == "" {
					hosts[idx].User = fields[1]
				}
			}
		}
	}
	// Linked hosts and Tailscale (100.x) hosts rise to the top.
	sort.SliceStable(hosts, func(i, j int) bool {
		score := func(h CodingSSHHost) int {
			if h.AlreadyLinked {
				return 0
			}
			if strings.HasPrefix(h.HostName, "100.") {
				return 1
			}
			return 2
		}
		return score(hosts[i]) < score(hosts[j])
	})
	return hosts
}

// SetCodingToolEnabled toggles a single local coding CLI on or off cleanly in
// external_agents.disabled (and pins its binary path when enabling so GUI
// launches always find it).
func (a *App) SetCodingToolEnabled(id string, on bool) (CodingFleetView, error) {
	id = strings.ToLower(strings.TrimSpace(id))
	if id == "" {
		return a.CodingFleet(), errors.New("tool id is required")
	}
	err := a.changeExternalAgents(func(e *backend.ExternalAgents) error {
		next := make([]string, 0, len(e.Disabled))
		for _, d := range e.Disabled {
			if !strings.EqualFold(strings.TrimSpace(d), id) {
				next = append(next, d)
			}
		}
		if !on {
			next = append(next, id)
		} else {
			e.Enabled = true
			if e.Binaries == nil {
				e.Binaries = map[string]string{}
			}
			if strings.TrimSpace(e.Binaries[id]) == "" {
				if p, ok := backend.FindProgram(id); ok {
					e.Binaries[id] = p
				}
			}
		}
		e.Disabled = next
		return nil
	})
	if err == nil {
		a.emit("fleet:updated", map[string]any{"tool": id, "on": on})
	}
	return a.CodingFleet(), err
}

func validateSSHHostArg(host string) (string, error) {
	host = strings.TrimSpace(host)
	if host == "" {
		return "", errors.New("SSH host is required")
	}
	if strings.HasPrefix(host, "-") || strings.ContainsAny(host, " \t\r\n;|&$`'\"<>()") {
		return "", fmt.Errorf("invalid SSH host %q", host)
	}
	return host, nil
}

func runSSHCommand(ctx context.Context, host, script string) (string, string, error) {
	cmd := exec.CommandContext(ctx, "ssh",
		"-o", "BatchMode=yes",
		"-o", "ConnectTimeout=8",
		"-o", "StrictHostKeyChecking=accept-new",
		host,
		"sh", "-s",
	)
	cmd.Stdin = strings.NewReader(script)
	var out, errb bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &errb
	err := cmd.Run()
	return out.String(), errb.String(), err
}

const sshProbeScript = `
export PATH="$HOME/.local/bin:$HOME/.opencode/bin:$HOME/.bun/bin:$HOME/.cargo/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
echo "OS=$(uname -s | tr '[:upper:]' '[:lower:]')"
echo "ARCH=$(uname -m)"
echo "HOST=$(hostname -s 2>/dev/null || hostname)"
echo "HOME=$HOME"
[ -x "$HOME/.local/bin/superleo" ] && echo "HAS_SUPERLEO=1" || echo "HAS_SUPERLEO=0"
[ -f "$HOME/.superleo-agent/agent.json" ] && echo "ALREADY_JOINED=1" || echo "ALREADY_JOINED=0"
for d in "$HOME/Things/dev/apps" "$HOME/Things/dev" "$HOME/Things" "$HOME/Projects" "$HOME/dev" "$HOME/code" "$HOME/src"; do
  [ -d "$d" ] && echo "ROOT=$d"
done
for cli in claude agy codex grok cursor-agent pi opencode goose copilot kimi aider qwen; do
  p=$(command -v "$cli" 2>/dev/null || true)
  if [ -n "$p" ] && [ -x "$p" ]; then
    v=$("$p" --version 2>/dev/null | head -n 1 | tr '\r\t' '  ' | cut -c1-70 || true)
    signed=0
    case "$cli" in
      claude) [ -f "$HOME/.claude.json" ] || [ -d "$HOME/.claude" ] && signed=1 ;;
      agy) [ -d "$HOME/.gemini" ] && signed=1 ;;
      codex) [ -d "$HOME/.codex" ] && signed=1 ;;
      grok) [ -d "$HOME/.grok" ] && signed=1 ;;
      cursor-agent) [ -d "$HOME/.cursor" ] && signed=1 ;;
      *) signed=1 ;;
    esac
    printf 'CLI=%s\t%s\t%s\t%s\n' "$cli" "$p" "$signed" "$v"
  fi
done
if [ -f "$HOME/.superleo-agent/settings.json" ]; then
  echo "SETTINGS_START"
  cat "$HOME/.superleo-agent/settings.json"
  echo "SETTINGS_END"
fi
`

func normalizeArch(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "aarch64", "arm64":
		return "arm64"
	case "x86_64", "amd64":
		return "amd64"
	default:
		return strings.ToLower(strings.TrimSpace(raw))
	}
}

func parseSSHProbeOutput(host, out string, endpoints []JoinEndpoint) SSHMachineProbe {
	probe := SSHMachineProbe{
		Host:           host,
		CLIs:           []SSHDetectedCLI{},
		SuggestedRoots: []string{},
	}
	var settingsBuf strings.Builder
	inSettings := false

	for _, line := range strings.Split(out, "\n") {
		line = strings.TrimRight(line, "\r")
		if line == "SETTINGS_START" {
			inSettings = true
			continue
		}
		if line == "SETTINGS_END" {
			inSettings = false
			continue
		}
		if inSettings {
			settingsBuf.WriteString(line)
			settingsBuf.WriteByte('\n')
			continue
		}
		switch {
		case strings.HasPrefix(line, "OS="):
			probe.OS = strings.TrimPrefix(line, "OS=")
		case strings.HasPrefix(line, "ARCH="):
			probe.Arch = normalizeArch(strings.TrimPrefix(line, "ARCH="))
		case strings.HasPrefix(line, "HOST="):
			probe.HostName = strings.TrimPrefix(line, "HOST=")
		case line == "HAS_SUPERLEO=1":
			probe.HasSuperLeo = true
		case line == "ALREADY_JOINED=1":
			probe.AlreadyJoined = true
		case strings.HasPrefix(line, "ROOT="):
			probe.SuggestedRoots = append(probe.SuggestedRoots, strings.TrimPrefix(line, "ROOT="))
		case strings.HasPrefix(line, "CLI="):
			parts := strings.SplitN(strings.TrimPrefix(line, "CLI="), "\t", 4)
			if len(parts) >= 2 {
				id := parts[0]
				label := agentLabel(id)
				if p, ok := backend.PresetByID(id); ok && label == id {
					label = p.Label
				}
				cli := SSHDetectedCLI{
					ID:       id,
					Label:    label,
					Path:     parts[1],
					SignedIn: len(parts) > 2 && parts[2] == "1",
					Enabled:  true,
				}
				if len(parts) > 3 {
					cli.Version = strings.TrimSpace(parts[3])
				}
				probe.CLIs = append(probe.CLIs, cli)
			}
		}
	}

	// If remote already has settings.json, reflect its currently enabled/disabled CLIs.
	if settingsBuf.Len() > 0 {
		var s struct {
			ExternalAgents struct {
				Disabled []string `json:"disabled"`
			} `json:"external_agents"`
		}
		if json.Unmarshal([]byte(settingsBuf.String()), &s) == nil && len(s.ExternalAgents.Disabled) > 0 {
			off := map[string]bool{}
			for _, d := range s.ExternalAgents.Disabled {
				off[strings.ToLower(strings.TrimSpace(d))] = true
			}
			for i := range probe.CLIs {
				probe.CLIs[i].Enabled = !off[strings.ToLower(probe.CLIs[i].ID)]
			}
		}
	}

	if probe.HostName != "" {
		probe.SuggestedName = strings.ToLower(strings.Split(probe.HostName, ".")[0])
	} else {
		probe.SuggestedName = strings.ToLower(strings.Split(host, "@")[len(strings.Split(host, "@"))-1])
	}
	probe.CanDirectCopy = probe.OS == runtime.GOOS && probe.Arch == runtime.GOARCH
	if len(endpoints) > 0 {
		probe.SuggestedCore = endpoints[0].URL
	}
	if len(probe.SuggestedRoots) == 0 {
		probe.SuggestedRoots = []string{"~"}
	}
	return probe
}

// ProbeSSHMachine inspects an SSH-reachable machine to discover its OS, arch,
// installed coding CLIs, and workspace roots before 1-click joining.
func (a *App) ProbeSSHMachine(host string) (SSHMachineProbe, error) {
	cleanHost, err := validateSSHHostArg(host)
	if err != nil {
		return SSHMachineProbe{}, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	out, errb, err := runSSHCommand(ctx, cleanHost, sshProbeScript)
	if err != nil {
		msg := strings.TrimSpace(errb)
		if msg == "" {
			msg = err.Error()
		}
		return SSHMachineProbe{}, fmt.Errorf("ssh %s: %s", cleanHost, msg)
	}
	fleet := a.CodingFleet()
	return parseSSHProbeOutput(cleanHost, out, fleet.JoinEndpoints), nil
}

// InstallRemoteAgentSSH deploys SuperLeo to a remote SSH host (copying this
// machine's signed binary directly when OS/arch match), pairs it to this core,
// configures the chosen coding CLIs, starts the persistent background service,
// and waits for it to appear online.
func (a *App) InstallRemoteAgentSSH(req SSHInstallRequest) (SSHInstallResult, error) {
	host, err := validateSSHHostArg(req.Host)
	if err != nil {
		return SSHInstallResult{}, err
	}
	res := SSHInstallResult{Host: host, Steps: []string{}}

	probe, err := a.ProbeSSHMachine(host)
	if err != nil {
		return res, err
	}
	res.Steps = append(res.Steps, fmt.Sprintf("Probed %s (%s/%s, %d CLIs found)", host, probe.OS, probe.Arch, len(probe.CLIs)))

	name := strings.TrimSpace(req.Name)
	if name == "" {
		name = probe.SuggestedName
	}
	if !validLinkName(name) {
		return res, fmt.Errorf("invalid machine name %q: use letters, digits, - _ or .", name)
	}
	res.Name = name

	coreURL := strings.TrimSpace(req.CoreURL)
	if coreURL == "" {
		coreURL = probe.SuggestedCore
	}
	if coreURL == "" {
		return res, errors.New("this SuperLeo's agent door is not listening on any reachable address")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()

	// Step 1: Ensure ~/.local/bin/superleo exists on the remote host.
	if probe.CanDirectCopy {
		self, err := os.Executable()
		if err != nil {
			return res, fmt.Errorf("locate current superleo binary: %w", err)
		}
		if _, errb, err := runSSHCommand(ctx, host, "mkdir -p ~/.local/bin"); err != nil {
			return res, fmt.Errorf("prepare remote bin dir: %s", strings.TrimSpace(errb))
		}
		scpCmd := exec.CommandContext(ctx, "scp",
			"-o", "BatchMode=yes",
			"-o", "ConnectTimeout=8",
			"-o", "StrictHostKeyChecking=accept-new",
			self,
			host+":~/.local/bin/superleo",
		)
		if out, err := scpCmd.CombinedOutput(); err != nil {
			return res, fmt.Errorf("scp superleo binary: %s (%v)", strings.TrimSpace(string(out)), err)
		}
		_, _, _ = runSSHCommand(ctx, host, "chmod +x ~/.local/bin/superleo")
		// Also copy superleo-cchook if present beside our binary so remote
		// Claude Code hooks stay fast (sub-5ms).
		if slim := slimHookBeside(self); slim != "" {
			scpSlim := exec.CommandContext(ctx, "scp",
				"-o", "BatchMode=yes",
				"-o", "ConnectTimeout=8",
				"-o", "StrictHostKeyChecking=accept-new",
				slim,
				host+":~/.local/bin/"+ccSlimHookName,
			)
			if scpSlim.Run() == nil {
				_, _, _ = runSSHCommand(ctx, host, "chmod +x ~/.local/bin/"+ccSlimHookName)
			}
		}
		res.Steps = append(res.Steps, "Deployed matching SuperLeo binary via scp")
	} else if !probe.HasSuperLeo {
		// Cross-OS/arch Linux install via official release tarball.
		if probe.OS != "linux" || (probe.Arch != "amd64" && probe.Arch != "arm64") {
			return res, fmt.Errorf("cannot auto-deploy binary to %s/%s; install superleo there first and use the manual join command", probe.OS, probe.Arch)
		}
		dlScript := fmt.Sprintf(`set -e
mkdir -p "$HOME/.local/bin"
ARCH=%s
URL="https://github.com/superleo-ai/superleo/releases/latest/download/superleo-linux-${ARCH}.tar.gz"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
curl -fsSL "$URL" -o "$TMP/superleo.tar.gz"
tar -xzf "$TMP/superleo.tar.gz" -C "$TMP"
BIN=$(find "$TMP" -type f -name 'superleo*' | head -n 1)
cp "$BIN" "$HOME/.local/bin/superleo"
chmod +x "$HOME/.local/bin/superleo"
`, probe.Arch)
		if _, errb, err := runSSHCommand(ctx, host, dlScript); err != nil {
			return res, fmt.Errorf("download superleo for linux/%s: %s", probe.Arch, strings.TrimSpace(errb))
		}
		res.Steps = append(res.Steps, fmt.Sprintf("Installed SuperLeo for linux/%s", probe.Arch))
	} else {
		res.Steps = append(res.Steps, "Using existing ~/.local/bin/superleo on remote host")
	}

	// Step 2: Mint a fresh pairing code and join the remote host.
	joinInfo, err := a.AgentJoinCode()
	if err != nil {
		return res, err
	}
	if joinInfo.Error != "" || joinInfo.Code == "" {
		return res, errors.New(firstNonEmpty(joinInfo.Error, "could not mint pairing code"))
	}
	joinScript := fmt.Sprintf(`"$HOME/.local/bin/superleo" agent join %q %q -name %q`, coreURL, joinInfo.Code, name)
	if out, errb, err := runSSHCommand(ctx, host, joinScript); err != nil {
		msg := strings.TrimSpace(errb)
		if msg == "" {
			msg = strings.TrimSpace(out)
		}
		return res, fmt.Errorf("remote agent join failed: %s", msg)
	}
	res.Steps = append(res.Steps, fmt.Sprintf("Paired %q with %s", name, coreURL))

	// Step 3: Apply selected CLIs & roots to ~/.superleo-agent/settings.json and restart.
	if err := applyRemoteCLISettings(ctx, host, probe, req.EnabledCLIs, req.Roots); err != nil {
		return res, err
	}
	res.Steps = append(res.Steps, "Configured selected coding CLIs and restarted background agent")

	// Step 3b: If Claude Code is enabled on the remote host, automatically
	// install SuperLeo's Claude Code hooks so live terminal sessions report
	// real-time tools, transcripts, and direct reply routing.
	claudeEnabled := slices.Contains(req.EnabledCLIs, "claude")
	if len(req.EnabledCLIs) == 0 {
		for _, c := range probe.CLIs {
			if c.ID == "claude" {
				claudeEnabled = true
				break
			}
		}
	}
	if claudeEnabled {
		if _, _, err := runSSHCommand(ctx, host, `"$HOME/.local/bin/superleo" hook install`); err == nil {
			res.Steps = append(res.Steps, "Installed Claude Code live session hooks")
		}
	}

	// Step 4: Wait briefly for the live gRPC agent link to appear.
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		for _, m := range a.LinkedAgents() {
			if strings.EqualFold(m.Name, name) {
				res.Connected = true
				res.CLIs = append([]string(nil), m.CLIs...)
				a.emit("fleet:updated", map[string]any{"machine": name, "connected": true})
				return res, nil
			}
		}
		time.Sleep(350 * time.Millisecond)
	}
	a.emit("fleet:updated", map[string]any{"machine": name, "connected": false})
	return res, nil
}

func applyRemoteCLISettings(ctx context.Context, host string, probe SSHMachineProbe, enabledCLIs, roots []string) error {
	enabledSet := map[string]bool{}
	for _, c := range enabledCLIs {
		if c = strings.ToLower(strings.TrimSpace(c)); c != "" {
			enabledSet[c] = true
		}
	}
	// If none explicitly passed, keep all probed CLIs enabled.
	if len(enabledSet) == 0 {
		for _, c := range probe.CLIs {
			enabledSet[strings.ToLower(c.ID)] = true
		}
	}

	bins := map[string]string{}
	for _, c := range probe.CLIs {
		id := strings.ToLower(c.ID)
		if enabledSet[id] && c.Path != "" {
			bins[id] = c.Path
		}
	}
	disabled := []string{}
	for _, id := range knownSSHCLIs {
		if !enabledSet[id] {
			disabled = append(disabled, id)
		}
	}
	sort.Strings(disabled)

	if len(roots) == 0 {
		roots = probe.SuggestedRoots
	}
	payload, _ := json.Marshal(map[string]any{
		"binaries": bins,
		"disabled": disabled,
		"roots":    roots,
	})

	restart := `systemctl --user restart superleo-agent.service 2>/dev/null || true`
	if probe.OS == "darwin" {
		restart = `launchctl kickstart -k "gui/$(id -u)/cn.superleo.superleo-agent" 2>/dev/null || true`
	}

	script := fmt.Sprintf(`python3 - <<'PY'
import json, os
p = os.path.expanduser("~/.superleo-agent/settings.json")
d = {}
if os.path.exists(p):
    with open(p) as f:
        d = json.load(f)
cfg = json.loads(%q)
ea = d.setdefault("external_agents", {})
ea["enabled"] = True
ea["unattended"] = True
ea["binaries"] = cfg["binaries"]
ea["disabled"] = cfg["disabled"]
if cfg.get("roots"):
    ea["roots"] = cfg["roots"]
os.makedirs(os.path.dirname(p), exist_ok=True)
with open(p, "w") as f:
    json.dump(d, f, indent=2, ensure_ascii=False)
    f.write("\n")
PY
%s
`, string(payload), restart)

	_, errb, err := runSSHCommand(ctx, host, script)
	if err != nil {
		return fmt.Errorf("configure remote CLIs on %s: %s", host, strings.TrimSpace(errb))
	}
	return nil
}

// UpdateRemoteMachineCLIs updates which coding CLIs an already-joined SSH
// machine exposes to this SuperLeo core without re-pairing.
func (a *App) UpdateRemoteMachineCLIs(host string, enabledCLIs []string) (CodingFleetView, error) {
	cleanHost, err := validateSSHHostArg(host)
	if err != nil {
		return a.CodingFleet(), err
	}
	probe, err := a.ProbeSSHMachine(cleanHost)
	if err != nil {
		return a.CodingFleet(), err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	if err := applyRemoteCLISettings(ctx, cleanHost, probe, enabledCLIs, nil); err != nil {
		return a.CodingFleet(), err
	}
	time.Sleep(1500 * time.Millisecond)
	a.emit("fleet:updated", map[string]any{"host": cleanHost})
	return a.CodingFleet(), nil
}

// DisconnectLinkedMachine unpairs a linked remote machine (removing its device
// token so it can no longer connect until re-paired).
func (a *App) DisconnectLinkedMachine(name string) (CodingFleetView, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return a.CodingFleet(), errors.New("machine name is required")
	}
	store, err := openDevices(devicesPath())
	if err != nil {
		return a.CodingFleet(), err
	}
	want := "agent " + name
	for _, dev := range store.list() {
		if strings.EqualFold(dev.Name, want) || strings.EqualFold(dev.Name, name) {
			_, _ = store.revoke(dev.ID)
		}
	}
	hub := a.agents()
	hub.mu.Lock()
	delete(hub.agents, name)
	delete(hub.lost, name)
	delete(hub.lostRole, name)
	delete(hub.lostHello, name)
	hub.mu.Unlock()
	a.emit("fleet:updated", map[string]any{"machine": name, "disconnected": true})
	return a.CodingFleet(), nil
}

// helper used by tests & UI
func fleetRunnableLocalIDs(fleet CodingFleetView) []string {
	out := []string{}
	for _, l := range fleet.Local {
		if l.Installed && !l.Off && !slices.Contains(out, l.ID) {
			out = append(out, l.ID)
		}
	}
	return out
}
