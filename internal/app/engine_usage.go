package app

// What the queen's engine costs the person, read from the place that knows.
//
// With the person's own API key, SuperLeo makes the model calls itself and its
// meter counts the tokens. With a subscription CLI (Codex, Claude Code) the
// CLI makes them and the meter sees nothing, so the panel shows the plan's own
// figures instead: Codex writes its usage limits into every session log;
// Claude Code logs token counts only (its plan limits are not on disk).
// Only this machine's logs are read.

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/liliang-cn/superleo/internal/backend"
)

// UsageWindow is one usage limit of a plan.
type UsageWindow struct {
	Label   string  `json:"label"` // "5h", "week"
	Percent float64 `json:"percent"`
	// ResetsAt is unix seconds; 0 when the window has already rolled over.
	ResetsAt int64 `json:"resetsAt,omitempty"`
}

// EngineUsage is what the panel shows for the queen's engine.
type EngineUsage struct {
	// Mode is "key" (SuperLeo's own model calls, counted by the meter) or
	// "subscription" (a CLI on the person's plan).
	Mode string `json:"mode"`
	CLI  string `json:"cli,omitempty"` // "codex", "claude"
	// Remote: the engine runs on another machine, whose logs are not read here.
	Remote  bool          `json:"remote,omitempty"`
	Windows []UsageWindow `json:"windows,omitempty"`
	// Tokens is today's count from the CLI's own logs, where it keeps no limits.
	Tokens int `json:"tokens,omitempty"`
}

// EngineUsage is the usage figures for whatever thinks for the queen now.
func (a *App) EngineUsage() EngineUsage {
	a.mu.Lock()
	var h backend.HiveSettings
	if a.settings != nil {
		h = a.settings.Hive
	}
	a.mu.Unlock()
	return engineUsageFor(h, a.queenEngineNow(), time.Now())
}

func engineUsageFor(h backend.HiveSettings, now string, at time.Time) EngineUsage {
	engine := now
	if engine == "" {
		if on := h.QueenEnginesOn(); len(on) > 0 {
			engine = on[0]
		}
	}
	if engine == "" || engine == backend.QueenEngineSuperLeo || engine == queenNowSuperLeo {
		return EngineUsage{Mode: "key"}
	}
	cli, _, remote := splitRemoteCLI(engine)
	if !remote {
		cli = engine
	}
	if cli != "codex" && cli != "claude" {
		return EngineUsage{Mode: "key"}
	}
	out := EngineUsage{Mode: "subscription", CLI: cli, Remote: remote}
	if remote {
		return out
	}
	switch cli {
	case "codex":
		out.Windows = codexLimits(at)
	case "claude":
		out.Tokens = claudeTokensToday(at)
	}
	return out
}

// usageCache keeps a read for a short while: the panel asks every few seconds
// and the logs can be large.
var usageCache struct {
	sync.Mutex
	at   time.Time
	key  string
	data any
}

func cachedUsage[T any](key string, fn func() T) T {
	c := &usageCache
	c.Lock()
	defer c.Unlock()
	if v, ok := c.data.(T); ok && c.key == key && time.Since(c.at) < 15*time.Second {
		return v
	}
	v := fn()
	c.at, c.key, c.data = time.Now(), key, v
	return v
}

// tailLines calls fn for each whole line in the last part of a file.
func tailLines(path string, fn func([]byte)) {
	f, err := os.Open(path)
	if err != nil {
		return
	}
	defer f.Close()
	partial := false
	if st, err := f.Stat(); err == nil && st.Size() > sessionLogTail {
		if _, err := f.Seek(st.Size()-sessionLogTail, io.SeekStart); err == nil {
			partial = true
		}
	}
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 0, 1<<20), 16<<20)
	for sc.Scan() {
		if partial {
			partial = false
			continue
		}
		if line := bytes.TrimSpace(sc.Bytes()); len(line) > 0 {
			fn(line)
		}
	}
}

// newestFirst lists files matching a glob, most recently written first.
func newestFirst(pattern string) []string {
	m, _ := filepath.Glob(pattern)
	sort.Slice(m, func(i, j int) bool { return modTime(m[i]).After(modTime(m[j])) })
	return m
}

// codexLimits reads the plan's usage limits from the newest codex session log
// that carries them. A window whose reset time has passed reads 0%: the log's
// figure is from before it rolled over.
func codexLimits(now time.Time) []UsageWindow {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil
	}
	return cachedUsage("codex"+home, func() []UsageWindow {
		files := newestFirst(filepath.Join(home, ".codex", "sessions", "*", "*", "*", "rollout-*.jsonl"))
		if len(files) > 8 {
			files = files[:8]
		}
		for _, f := range files {
			var last []UsageWindow
			tailLines(f, func(line []byte) {
				if !bytes.Contains(line, []byte(`"rate_limits"`)) {
					return
				}
				if w := codexWindows(line, now); len(w) > 0 {
					last = w
				}
			})
			if len(last) > 0 {
				return last
			}
		}
		return nil
	})
}

// codexWindows reads the limits out of one token_count line.
func codexWindows(line []byte, now time.Time) []UsageWindow {
	var m struct {
		Payload struct {
			Type       string `json:"type"`
			RateLimits struct {
				Primary   *codexWindow `json:"primary"`
				Secondary *codexWindow `json:"secondary"`
			} `json:"rate_limits"`
		} `json:"payload"`
	}
	if json.Unmarshal(line, &m) != nil || m.Payload.Type != "token_count" {
		return nil
	}
	var out []UsageWindow
	for _, w := range []*codexWindow{m.Payload.RateLimits.Primary, m.Payload.RateLimits.Secondary} {
		if w == nil {
			continue
		}
		u := UsageWindow{Label: windowLabel(w.Minutes), Percent: w.Used, ResetsAt: w.ResetsAt}
		if w.ResetsAt > 0 && w.ResetsAt <= now.Unix() {
			u.Percent, u.ResetsAt = 0, 0
		}
		out = append(out, u)
	}
	return out
}

type codexWindow struct {
	Used     float64 `json:"used_percent"`
	Minutes  int     `json:"window_minutes"`
	ResetsAt int64   `json:"resets_at"`
}

func windowLabel(minutes int) string {
	switch {
	case minutes >= 10080:
		return "week"
	case minutes >= 60 && minutes%60 == 0:
		return strconv.Itoa(minutes/60) + "h"
	default:
		return strconv.Itoa(minutes) + "m"
	}
}

// claudeTokensToday adds up what Claude Code's logs say today's turns used
// (input, output and cache writes; cache reads are re-reads, not new work).
// A message is logged once per content block with a growing count, so the
// last line of each message id wins. A day's logs run to tens of megabytes,
// so each file is read once and then only from where the last read stopped.
func claudeTokensToday(now time.Time) int {
	home, err := os.UserHomeDir()
	if err != nil {
		return 0
	}
	y, mo, d := now.Date()
	start := time.Date(y, mo, d, 0, 0, 0, 0, now.Location())
	c := &claudeDay
	c.Lock()
	defer c.Unlock()
	if key := home + "|" + start.Format("2006-01-02"); c.key != key {
		c.key, c.files = key, map[string]*claudeFile{}
	}
	total := 0
	for _, path := range newestFirst(filepath.Join(home, ".claude", "projects", "*", "*.jsonl")) {
		if modTime(path).Before(start) {
			break
		}
		cf := c.files[path]
		if cf == nil {
			cf = &claudeFile{msgs: map[string]int{}}
			c.files[path] = cf
		}
		cf.readFrom(path, start)
		for _, n := range cf.msgs {
			total += n
		}
	}
	return total
}

// claudeDay is what has been read of today's Claude Code logs.
var claudeDay struct {
	sync.Mutex
	key   string
	files map[string]*claudeFile
}

type claudeFile struct {
	off  int64
	msgs map[string]int
}

// readFrom reads the lines added since the last read. A line still being
// written (no newline yet) is left for next time.
func (cf *claudeFile) readFrom(path string, start time.Time) {
	f, err := os.Open(path)
	if err != nil {
		return
	}
	defer f.Close()
	if st, err := f.Stat(); err != nil || st.Size() < cf.off {
		// Rewritten or truncated: start over.
		cf.off, cf.msgs = 0, map[string]int{}
	}
	if _, err := f.Seek(cf.off, io.SeekStart); err != nil {
		return
	}
	r := bufio.NewReaderSize(f, 1<<20)
	for {
		line, err := r.ReadBytes('\n')
		if err != nil {
			return
		}
		cf.off += int64(len(line))
		if !bytes.Contains(line, []byte(`"usage"`)) {
			continue
		}
		var m struct {
			Type      string `json:"type"`
			Timestamp string `json:"timestamp"`
			Message   struct {
				ID    string `json:"id"`
				Usage struct {
					In     int `json:"input_tokens"`
					Out    int `json:"output_tokens"`
					Create int `json:"cache_creation_input_tokens"`
				} `json:"usage"`
			} `json:"message"`
		}
		if json.Unmarshal(line, &m) != nil || m.Type != "assistant" || m.Message.ID == "" {
			continue
		}
		if lineTime(m.Timestamp).Before(start) {
			continue
		}
		cf.msgs[m.Message.ID] = m.Message.Usage.In + m.Message.Usage.Out + m.Message.Usage.Create
	}
}

// CLIPlanStatus summarizes the subscription tier, rolling usage windows, and
// active rate-limit state (e.g. Claude Pro 5-hour limit with exact resetsAt)
// for a local or linked-machine coding CLI.
type CLIPlanStatus struct {
	CLI         string        `json:"cli"`
	Machine     string        `json:"machine,omitempty"`
	Plan        string        `json:"plan,omitempty"`
	Account     string        `json:"account,omitempty"`
	Limited     bool          `json:"limited,omitempty"`
	LimitKind   string        `json:"limitKind,omitempty"`
	LimitReason string        `json:"limitReason,omitempty"`
	ResetsAt    int64         `json:"resetsAt,omitempty"`
	Windows     []UsageWindow `json:"windows,omitempty"`
	TokensToday int           `json:"tokensToday,omitempty"`
}

var planCache struct {
	sync.Mutex
	entries map[string]struct {
		at   time.Time
		data CLIPlanStatus
	}
}

// CLIPlanStatus returns subscription tier and active quota / rate-limit state
// for a coding agent ("claude", "codex", "claude.air", ...). Remote agents are
// queried transparently over the agent link and cached briefly on core.
func (a *App) CLIPlanStatus(agent string) CLIPlanStatus {
	agent = strings.TrimSpace(agent)
	if agent == "" {
		return CLIPlanStatus{}
	}
	cli, host, remote := splitRemoteCLI(agent)
	if !remote {
		cli = strings.ToLower(agent)
		return localCLIPlanStatus(cli, time.Now())
	}
	key := cli + "@" + host
	planCache.Lock()
	if planCache.entries != nil {
		if e, ok := planCache.entries[key]; ok && time.Since(e.at) < 15*time.Second {
			planCache.Unlock()
			return e.data
		}
	}
	planCache.Unlock()

	c := a.agents().get(host)
	if c == nil {
		return CLIPlanStatus{CLI: cli, Machine: host}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
	defer cancel()
	var out CLIPlanStatus
	if err := c.call(ctx, "CLIPlanStatus", []any{cli}, &out); err != nil {
		return CLIPlanStatus{CLI: cli, Machine: host}
	}
	out.CLI = cli
	out.Machine = host
	planCache.Lock()
	if planCache.entries == nil {
		planCache.entries = map[string]struct {
			at   time.Time
			data CLIPlanStatus
		}{}
	}
	planCache.entries[key] = struct {
		at   time.Time
		data CLIPlanStatus
	}{at: time.Now(), data: out}
	planCache.Unlock()
	return out
}

func localCLIPlanStatus(cli string, now time.Time) CLIPlanStatus {
	out := CLIPlanStatus{CLI: cli}
	switch cli {
	case "claude":
		readClaudePlanMeta(&out, now)
		readClaudeRateLimit(&out, now)
		out.TokensToday = claudeTokensToday(now)
	case "codex":
		out.Windows = codexLimits(now)
		for _, w := range out.Windows {
			if w.Percent >= 100 && (w.ResetsAt == 0 || w.ResetsAt > now.Unix()) {
				out.Limited = true
				out.LimitKind = w.Label
				out.ResetsAt = w.ResetsAt
				break
			}
		}
	}
	return out
}

func formatClaudeTier(orgType, tier string) string {
	s := strings.ToLower(strings.TrimSpace(orgType))
	if s == "" {
		s = strings.ToLower(strings.TrimSpace(tier))
	}
	switch {
	case strings.Contains(s, "max"):
		return "Max"
	case strings.Contains(s, "pro"):
		return "Pro"
	case strings.Contains(s, "team"):
		return "Team"
	case strings.Contains(s, "enterprise"):
		return "Enterprise"
	default:
		return ""
	}
}

func readClaudePlanMeta(out *CLIPlanStatus, now time.Time) {
	home, err := os.UserHomeDir()
	if err != nil {
		return
	}
	raw, err := os.ReadFile(filepath.Join(home, ".claude.json"))
	if err != nil {
		return
	}
	var cfg struct {
		OAuthAccount struct {
			EmailAddress string `json:"emailAddress"`
			OrgType      string `json:"organizationType"`
			OrgTier      string `json:"organizationRateLimitTier"`
			UserTier     string `json:"userRateLimitTier"`
		} `json:"oauthAccount"`
		CachedUsage struct {
			Utilization struct {
				FiveHour *struct {
					Utilization float64 `json:"utilization"`
					ResetsAt    string  `json:"resets_at"`
				} `json:"five_hour"`
				SevenDay *struct {
					Utilization float64 `json:"utilization"`
					ResetsAt    string  `json:"resets_at"`
				} `json:"seven_day"`
			} `json:"utilization"`
		} `json:"cachedUsageUtilization"`
	}
	if json.Unmarshal(raw, &cfg) != nil {
		return
	}
	out.Plan = formatClaudeTier(cfg.OAuthAccount.OrgType, firstNonEmpty(cfg.OAuthAccount.UserTier, cfg.OAuthAccount.OrgTier))
	out.Account = strings.TrimSpace(cfg.OAuthAccount.EmailAddress)

	addWin := func(label string, pct float64, resetsISO string) {
		var resets int64
		if resetsISO != "" {
			if t := lineTime(resetsISO); !t.IsZero() {
				if t.Unix() <= now.Unix() {
					pct = 0
				} else {
					resets = t.Unix()
				}
			}
		}
		if pct > 0 || resets > 0 {
			out.Windows = append(out.Windows, UsageWindow{Label: label, Percent: pct, ResetsAt: resets})
		}
	}
	if w := cfg.CachedUsage.Utilization.FiveHour; w != nil {
		addWin("5h", w.Utilization, w.ResetsAt)
	}
	if w := cfg.CachedUsage.Utilization.SevenDay; w != nil {
		addWin("week", w.Utilization, w.ResetsAt)
	}
}

// readClaudeRateLimit scans the tail of the newest Claude Code transcripts for
// a structured quotaLimits / rate_limit_info rejection whose resetsAt is still
// in the future (and has not been superseded by a newer successful model turn).
func readClaudeRateLimit(out *CLIPlanStatus, now time.Time) {
	home, err := os.UserHomeDir()
	if err != nil {
		return
	}
	files := newestFirst(filepath.Join(home, ".claude", "projects", "*", "*.jsonl"))
	if len(files) > 6 {
		files = files[:6]
	}
	var latestLimitTime time.Time
	var latestSuccessTime time.Time
	var foundKind, foundReason string
	var foundResets int64

	for _, f := range files {
		if now.Sub(modTime(f)) > 12*time.Hour {
			break
		}
		tailLines(f, func(line []byte) {
			if bytes.Contains(line, []byte(`"rate_limit"`)) || bytes.Contains(line, []byte(`"quotaLimits"`)) || bytes.Contains(line, []byte(`"usage_limit_reached"`)) {
				var m struct {
					Timestamp string `json:"timestamp"`
					Error     string `json:"error"`
					APIError  string `json:"apiError"`
					Quota     *struct {
						Status        string `json:"status"`
						ResetsAt      int64  `json:"resetsAt"`
						RateLimitType string `json:"rateLimitType"`
					} `json:"quotaLimits"`
					Params *struct {
						PlanLimitLine string `json:"plan_limit_line"`
						Info          *struct {
							Status        string `json:"status"`
							ResetsAt      int64  `json:"resetsAt"`
							RateLimitType string `json:"rateLimitType"`
						} `json:"rate_limit_info"`
					} `json:"apiErrorParams"`
					Message struct {
						Content []struct {
							Type string `json:"type"`
							Text string `json:"text"`
						} `json:"content"`
					} `json:"message"`
				}
				if json.Unmarshal(line, &m) != nil {
					return
				}
				var resets int64
				var rlType string
				rejected := m.Error == "rate_limit" || m.APIError == "usage_limit_reached"
				if m.Quota != nil && m.Quota.ResetsAt > 0 {
					resets = m.Quota.ResetsAt
					rlType = m.Quota.RateLimitType
					if m.Quota.Status == "rejected" {
						rejected = true
					}
				}
				if resets == 0 && m.Params != nil && m.Params.Info != nil && m.Params.Info.ResetsAt > 0 {
					resets = m.Params.Info.ResetsAt
					rlType = m.Params.Info.RateLimitType
					if m.Params.Info.Status == "rejected" {
						rejected = true
					}
				}
				if !rejected || resets <= now.Unix() {
					return
				}
				ts := lineTime(m.Timestamp)
				if !ts.After(latestLimitTime) && !latestLimitTime.IsZero() {
					return
				}
				reason := ""
				if m.Params != nil {
					reason = strings.TrimSpace(m.Params.PlanLimitLine)
				}
				if reason == "" {
					for _, b := range m.Message.Content {
						if b.Type == "text" && strings.TrimSpace(b.Text) != "" {
							reason = strings.TrimSpace(b.Text)
							break
						}
					}
				}
				latestLimitTime = ts
				foundResets = resets
				foundReason = reason
				switch rlType {
				case "seven_day", "weekly":
					foundKind = "week"
				default:
					foundKind = "5h"
				}
				return
			}
			// Track real non-synthetic model responses so a lifted limit clears immediately.
			if bytes.Contains(line, []byte(`"type":"assistant"`)) && !bytes.Contains(line, []byte(`"<synthetic>"`)) && !bytes.Contains(line, []byte(`"isApiErrorMessage":true`)) {
				var m struct {
					Type      string `json:"type"`
					Timestamp string `json:"timestamp"`
					Message   struct {
						Model string `json:"model"`
					} `json:"message"`
				}
				if json.Unmarshal(line, &m) == nil && m.Type == "assistant" && m.Message.Model != "" && m.Message.Model != "<synthetic>" {
					if ts := lineTime(m.Timestamp); ts.After(latestSuccessTime) {
						latestSuccessTime = ts
					}
				}
			}
		})
	}

	if foundResets > now.Unix() && !latestSuccessTime.After(latestLimitTime) {
		out.Limited = true
		out.LimitKind = foundKind
		out.LimitReason = foundReason
		out.ResetsAt = foundResets
		updated := false
		for i := range out.Windows {
			if out.Windows[i].Label == foundKind {
				out.Windows[i].Percent = 100
				out.Windows[i].ResetsAt = foundResets
				updated = true
				break
			}
		}
		if !updated {
			out.Windows = append([]UsageWindow{{Label: foundKind, Percent: 100, ResetsAt: foundResets}}, out.Windows...)
		}
	}
}

// FleetAgentMetric aggregates today's activity, tokens, tool calls, and quota
// state for one coding agent (local or on a linked machine).
type FleetAgentMetric struct {
	ID          string `json:"id"`
	CLI         string `json:"cli"`
	Machine     string `json:"machine,omitempty"`
	Plan        string `json:"plan,omitempty"`
	Limited     bool   `json:"limited,omitempty"`
	LimitKind   string `json:"limitKind,omitempty"`
	ResetsAt    int64  `json:"resetsAt,omitempty"`
	TokensToday int    `json:"tokensToday,omitempty"`
	RunsToday   int    `json:"runsToday,omitempty"`
	ActiveRuns  int    `json:"activeRuns,omitempty"`
	TermWorking int    `json:"termWorking,omitempty"`
	TermWaiting int    `json:"termWaiting,omitempty"`
	TermIdle    int    `json:"termIdle,omitempty"`
	TermTools   int    `json:"termTools,omitempty"`
	Doing       string `json:"doing,omitempty"`
}

// FleetSessionMetric describes one live or recently active coding session
// (SuperLeo run or terminal session) across core and linked machines so the
// 3D World pills, robot hologram screens, and CEO live board show live output.
type FleetSessionMetric struct {
	AgentID   string   `json:"agentId"`
	CLI       string   `json:"cli"`
	Machine   string   `json:"machine,omitempty"`
	ConvID    string   `json:"convId,omitempty"`
	SessionID string   `json:"sessionId,omitempty"`
	Project   string   `json:"project,omitempty"`
	Title     string   `json:"title,omitempty"`
	Tail      []string `json:"tail,omitempty"`
	State     string   `json:"state"`          // working | waiting | limited | idle | failed | done
	Wait      string   `json:"wait,omitempty"` // permission | input
	Tool      string   `json:"tool,omitempty"`
	Source    string   `json:"source"` // superleo | terminal | process
	Since     string   `json:"since,omitempty"`
	Tools     int      `json:"tools,omitempty"`
	Limited   bool     `json:"limited,omitempty"`
	LimitKind string   `json:"limitKind,omitempty"`
	ResetsAt  int64    `json:"resetsAt,omitempty"`
}

// FleetOverviewData is the unified cross-agent telemetry snapshot for the 3D
// World holographic console screens and corner HUD panels ("one ring to rule
// them all").
type FleetOverviewData struct {
	TokensToday int                  `json:"tokensToday"`
	RunsToday   int                  `json:"runsToday"`
	FailedToday int                  `json:"failedToday"`
	TermTools   int                  `json:"termTools"`
	Agents      []FleetAgentMetric   `json:"agents"`
	Sessions    []FleetSessionMetric `json:"sessions"`
}

var fleetOverviewCache struct {
	sync.Mutex
	at   time.Time
	data FleetOverviewData
}

var headlineCache struct {
	sync.Mutex
	entries map[string]struct {
		stamp string
		at    time.Time
		title string
		tail  []string
	}
}

// sessionPreview returns the latest human prompt and last 5 real output/tool
// lines from a local or linked terminal session log, cached by activity stamp
// so 3D robot hologram screens stream live output without stalling FleetOverview.
func (a *App) sessionPreview(machine, cli, session, stamp string, active bool) (string, []string) {
	if session == "" || !sessionLogCLIs[cli] || strings.HasPrefix(session, "pid:") {
		return "", nil
	}
	key := machine + "|" + cli + "|" + session
	maxAge := 25 * time.Second
	if active {
		maxAge = 3 * time.Second
	}
	headlineCache.Lock()
	if headlineCache.entries != nil {
		if e, ok := headlineCache.entries[key]; ok {
			if (!active && stamp != "" && e.stamp == stamp) || time.Since(e.at) < maxAge {
				headlineCache.Unlock()
				return e.title, e.tail
			}
		}
	}
	headlineCache.Unlock()

	var title string
	var tail []string
	if machine == "" || isCoreMachine(machine) {
		title, tail = readLocalSessionPreview(cli, session)
	} else if c := a.agents().get(machine); c != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		var log SessionLog
		if err := c.call(ctx, "CodingSessionLog", []any{"", cli, session}, &log); err == nil {
			title = latestPromptFromEvents(log.Events)
			tail = tailLinesFromEvents(log.Events, 5)
		}
	}

	headlineCache.Lock()
	if headlineCache.entries == nil {
		headlineCache.entries = map[string]struct {
			stamp string
			at    time.Time
			title string
			tail  []string
		}{}
	}
	if len(headlineCache.entries) > 128 {
		headlineCache.entries = map[string]struct {
			stamp string
			at    time.Time
			title string
			tail  []string
		}{}
	}
	headlineCache.entries[key] = struct {
		stamp string
		at    time.Time
		title string
		tail  []string
	}{stamp: stamp, at: time.Now(), title: title, tail: tail}
	headlineCache.Unlock()
	return title, tail
}

func readLocalSessionPreview(cli, session string) (string, []string) {
	path, err := sessionLogFile(cli, session)
	if err != nil {
		return "", nil
	}
	f, err := os.Open(path)
	if err != nil {
		return "", nil
	}
	defer f.Close()
	const tailMax = 256 << 10
	partial := false
	if st, err := f.Stat(); err == nil && st.Size() > tailMax {
		if _, err := f.Seek(st.Size()-tailMax, io.SeekStart); err == nil {
			partial = true
		}
	}
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 0, 256<<10), 4<<20)
	var events []CLIRunEvent
	for sc.Scan() {
		if partial {
			partial = false
			continue
		}
		line := bytes.TrimSpace(sc.Bytes())
		if len(line) == 0 {
			continue
		}
		var m map[string]any
		if json.Unmarshal(line, &m) != nil {
			continue
		}
		evs, _ := sessionLine(cli, m)
		if len(evs) > 0 {
			events = append(events, evs...)
			if len(events) > 80 {
				events = events[len(events)-80:]
			}
		}
	}
	return latestPromptFromEvents(events), tailLinesFromEvents(events, 5)
}

func latestPromptFromEvents(events []CLIRunEvent) string {
	for i := len(events) - 1; i >= 0; i-- {
		if events[i].Kind == "you" {
			clean := strings.Join(strings.Fields(events[i].Text), " ")
			if clean != "" {
				return cliClip(clean, 72)
			}
		}
	}
	return ""
}

// tailLinesFromEvents distills the newest N terminal-ready lines (tool calls,
// streaming/assistant output lines, errors, or the active user prompt) for
// projection onto a robot's 3D holographic desk screen.
func tailLinesFromEvents(events []CLIRunEvent, max int) []string {
	if max <= 0 {
		max = 5
	}
	var lines []string
	push := func(s string) {
		s = strings.TrimSpace(s)
		if s == "" {
			return
		}
		lines = append(lines, cliClip(s, 56))
	}
	shortTool := func(t string) string {
		if strings.HasPrefix(t, "mcp__") {
			parts := strings.Split(t, "__")
			return parts[len(parts)-1]
		}
		return t
	}
	for _, e := range events {
		switch e.Kind {
		case "you":
			clean := strings.Join(strings.Fields(e.Text), " ")
			if clean != "" {
				push("$ " + clean)
			}
		case "tool":
			t := shortTool(strings.TrimSpace(e.Tool))
			d := strings.Join(strings.Fields(e.Detail), " ")
			if t != "" && d != "" {
				push("▸ " + t + " " + d)
			} else if t != "" {
				push("▸ " + t)
			}
		case "text":
			for _, raw := range strings.Split(e.Text, "\n") {
				s := strings.TrimSpace(strings.TrimLeft(raw, "#*`>-• "))
				if s == "" || strings.HasPrefix(s, "---") || strings.HasPrefix(s, "```") {
					continue
				}
				push(s)
			}
		case "error":
			clean := strings.Join(strings.Fields(e.Text), " ")
			if clean != "" {
				push("✗ " + clean)
			}
		}
	}
	if len(lines) > max {
		lines = lines[len(lines)-max:]
	}
	return lines
}

// FleetOverview aggregates tokens, runs, terminal tool calls, and active work
// across EVERY local and linked coding agent so the 3D command screens and HUD
// reflect the entire agent fleet, not only internal hive calls.
func (a *App) FleetOverview() FleetOverviewData {
	fleetOverviewCache.Lock()
	if !fleetOverviewCache.at.IsZero() && time.Since(fleetOverviewCache.at) < 2*time.Second {
		d := fleetOverviewCache.data
		fleetOverviewCache.Unlock()
		return d
	}
	fleetOverviewCache.Unlock()

	out := a.buildFleetOverview(time.Now())

	fleetOverviewCache.Lock()
	fleetOverviewCache.at = time.Now()
	fleetOverviewCache.data = out
	fleetOverviewCache.Unlock()
	return out
}

func (a *App) buildFleetOverview(now time.Time) FleetOverviewData {
	y, mo, day := now.Date()
	startOfDay := time.Date(y, mo, day, 0, 0, 0, 0, now.Location())

	byID := map[string]*FleetAgentMetric{}
	ensure := func(cli, machine string) *FleetAgentMetric {
		cli = strings.ToLower(strings.TrimSpace(cli))
		machine = strings.TrimSpace(machine)
		if isCoreMachine(machine) {
			machine = ""
		}
		if machine != "" {
			cli = strings.TrimSuffix(cli, "."+strings.ToLower(machine))
		}
		id := cli
		if machine != "" {
			id = cli + "." + machine
		}
		m := byID[id]
		if m == nil {
			m = &FleetAgentMetric{ID: id, CLI: cli, Machine: machine}
			byID[id] = m
		}
		return m
	}

	out := FleetOverviewData{
		Agents:   []FleetAgentMetric{},
		Sessions: []FleetSessionMetric{},
	}
	seenConv := map[string]bool{}
	seenTermSession := map[string]bool{}

	// 1. All SuperLeo runs today (local + remote, including Queen turns for
	// accurate token accounting; Queen turns stay out of the coding Sessions list).
	for _, r := range a.CLIRuns() {
		m := ensure(r.Agent, r.Remote)
		if !r.Queen {
			prompt := cliClip(strings.Join(strings.Fields(r.Prompt), " "), 72)
			if r.State == "running" {
				m.ActiveRuns++
				if m.Doing == "" {
					m.Doing = cliClip(prompt, 42)
				}
				convID := ""
				if r.Thread != "" {
					convID = "cli:" + r.Thread
				}
				if convID == "" || !seenConv[convID] {
					if convID != "" {
						seenConv[convID] = true
					}
					var tail []string
					if d, err := a.CLIRunDetail(r.ID); err == nil {
						tail = tailLinesFromEvents(d.Events, 5)
					}
					if len(tail) == 0 && prompt != "" {
						tail = []string{"$ " + cliClip(prompt, 54)}
					}
					out.Sessions = append(out.Sessions, FleetSessionMetric{
						AgentID:   m.ID,
						CLI:       m.CLI,
						Machine:   m.Machine,
						ConvID:    convID,
						SessionID: r.Session,
						Project:   lastElem(r.Cwd),
						Title:     prompt,
						Tail:      tail,
						State:     "working",
						Source:    "superleo",
						Since:     r.Started.Format(time.RFC3339),
						Tools:     r.Tools,
					})
				}
			}
		}
		if !r.Started.Before(startOfDay) {
			m.RunsToday++
			out.RunsToday++
			tok := runTotalTokens(r)
			if tok > 0 {
				m.TokensToday += tok
			}
			if r.State == "failed" {
				out.FailedToday++
			}
		}
	}

	// 2. Live terminal sessions across core + all linked machines.
	ingestAct := func(machine, cli, source string, act CCActivity) {
		m := ensure(cli, machine)
		m.TermWorking += act.Working
		m.TermWaiting += act.Waiting
		m.TermIdle += act.Idle
		for _, s := range act.Sessions {
			sKey := m.Machine + "|" + m.CLI + "|" + s.ID
			if s.ID != "" && seenTermSession[sKey] {
				continue
			}
			if s.ID != "" {
				seenTermSession[sKey] = true
			}
			m.TermTools += s.Tools
			out.TermTools += s.Tools
			proj := firstNonEmpty(s.Project, m.CLI)
			if m.Doing == "" || s.State == actWorking || s.State == actWaiting {
				if s.State == actWorking {
					if s.Tool != "" {
						m.Doing = proj + " · " + s.Tool
					} else {
						m.Doing = proj + " · working"
					}
				} else if s.State == actWaiting {
					if s.Wait == "permission" && s.Tool != "" {
						m.Doing = proj + " · OK? " + s.Tool
					} else {
						m.Doing = proj + " · waiting"
					}
				} else if m.Doing == "" {
					m.Doing = proj + " · idle"
				}
			}
			src := "terminal"
			if source == cliSourceProcess {
				src = "process"
			}
			convID := ""
			if src != "process" && s.ID != "" && !strings.HasPrefix(s.ID, "pid:") {
				convID = "term:" + m.Machine + "|" + m.CLI + "|" + s.ID
			}
			since := s.Since
			if since.IsZero() {
				since = s.Started
			}
			if since.IsZero() {
				since = act.At
			}
			stamp := ""
			if !s.Last.IsZero() {
				stamp = s.Last.UTC().Format(time.RFC3339Nano)
			}
			stampKey := stamp + "#" + strconv.Itoa(s.Tools)
			var title string
			var tail []string
			if src != "process" && (s.State == actWorking || s.State == actWaiting || s.Tools > 0 || m.CLI == "claude" || m.CLI == "agy") {
				title, tail = a.sessionPreview(m.Machine, m.CLI, s.ID, stampKey, s.State == actWorking || s.State == actWaiting)
			}
			out.Sessions = append(out.Sessions, FleetSessionMetric{
				AgentID:   m.ID,
				CLI:       m.CLI,
				Machine:   m.Machine,
				ConvID:    convID,
				SessionID: s.ID,
				Project:   s.Project,
				Title:     title,
				Tail:      tail,
				State:     s.State,
				Wait:      s.Wait,
				Tool:      s.Tool,
				Source:    src,
				Since:     since.Format(time.RFC3339),
				Tools:     s.Tools,
			})
		}
	}
	for machine, clis := range a.CLIActivityAll() {
		for cli, act := range clis {
			ingestAct(machine, cli, act.Source, act.CCActivity)
		}
	}
	for machine, act := range a.CCActivityAll() {
		// Avoid double counting if already ingested via CLIActivityAll.
		id := "claude"
		if !isCoreMachine(machine) && machine != "" {
			id = "claude." + machine
		}
		if existing := byID[id]; existing != nil && (existing.TermWorking+existing.TermWaiting+existing.TermIdle) > 0 {
			continue
		}
		ingestAct(machine, "claude", cliSourcePlugin, act)
	}

	// 3. Plan/quota & today's log token totals for Claude/Codex agents (local + online linked machines).
	fleet := a.CodingFleet()
	for _, l := range fleet.Local {
		if l.Installed && !l.Off {
			m := ensure(l.ID, "")
			if l.ID == "claude" || l.ID == "codex" {
				st := a.CLIPlanStatus(l.ID)
				m.Plan = st.Plan
				m.Limited = st.Limited
				m.LimitKind = st.LimitKind
				m.ResetsAt = st.ResetsAt
				if st.TokensToday > m.TokensToday {
					m.TokensToday = st.TokensToday
				}
			}
		}
	}
	for _, mach := range fleet.Machines {
		if !mach.Online {
			continue
		}
		for _, cli := range mach.CLIs {
			m := ensure(cli, mach.Name)
			if cli == "claude" || cli == "codex" {
				st := a.CLIPlanStatus(cli + "." + mach.Name)
				m.Plan = st.Plan
				m.Limited = st.Limited
				m.LimitKind = st.LimitKind
				m.ResetsAt = st.ResetsAt
				if st.TokensToday > m.TokensToday {
					m.TokensToday = st.TokensToday
				}
			}
		}
	}

	// Annotate sessions whose agent currently has an active rate limit.
	for i := range out.Sessions {
		if m := byID[out.Sessions[i].AgentID]; m != nil && m.Limited && (m.ResetsAt == 0 || m.ResetsAt > now.Unix()) {
			out.Sessions[i].Limited = true
			out.Sessions[i].LimitKind = m.LimitKind
			out.Sessions[i].ResetsAt = m.ResetsAt
			if out.Sessions[i].State == actIdle {
				out.Sessions[i].State = "limited"
			}
		}
	}
	sessionRank := func(s FleetSessionMetric) int {
		switch {
		case s.State == actWaiting:
			return 0
		case s.Limited:
			return 1
		case s.State == actWorking && s.Source != "process":
			return 2
		case s.State == actWorking:
			return 3
		case s.Tools > 0 || s.Title != "":
			return 4
		default:
			return 5
		}
	}
	sort.SliceStable(out.Sessions, func(i, j int) bool {
		ri, rj := sessionRank(out.Sessions[i]), sessionRank(out.Sessions[j])
		if ri != rj {
			return ri < rj
		}
		return out.Sessions[i].Since > out.Sessions[j].Since
	})

	for _, m := range byID {
		out.TokensToday += m.TokensToday
		out.Agents = append(out.Agents, *m)
	}
	sort.Slice(out.Agents, func(i, j int) bool {
		ai, aj := out.Agents[i], out.Agents[j]
		bi := ai.ActiveRuns + ai.TermWorking + ai.TermWaiting
		bj := aj.ActiveRuns + aj.TermWorking + aj.TermWaiting
		if bi != bj {
			return bi > bj
		}
		if ai.Limited != aj.Limited {
			return ai.Limited
		}
		if ai.TokensToday != aj.TokensToday {
			return ai.TokensToday > aj.TokensToday
		}
		if ai.RunsToday != aj.RunsToday {
			return ai.RunsToday > aj.RunsToday
		}
		return ai.ID < aj.ID
	})

	return out
}

// runTotalTokens returns total tokens for one CLIRun without double-counting
// cached input tokens. ACP (grok/agy) and OpenAI-shaped usage already include
// Cache inside In, whereas Claude CLI reports uncached In separately.
func runTotalTokens(r CLIRun) int {
	if r.Agent == "claude" || strings.HasPrefix(r.Agent, "claude.") {
		return r.In + r.Cache + r.Out
	}
	if r.In >= r.Cache {
		return r.In + r.Out
	}
	return r.Cache + r.Out
}
