package app

// Universal Coding Session & Rate-Limit Handoff.
//
// Lets a developer hand off ANY coding conversation — a live terminal session
// (e.g. Claude Code on MacBook Air that just hit its 5-hour Pro limit) OR a
// SuperLeo coding thread — to another agent:
//   - Same machine (e.g. claude.air -> agy.air): continues directly in the
//     same workspace directory with full recent context.
//   - Cross-machine to this Mac (e.g. claude.air -> local agy): captures a
//     read-only git diff + small untracked text files from the source machine
//     over the agent link, matches the local repository, spins up an isolated
//     Git worktree on this Mac, applies the patch safely, and launches the
//     target agent inside that worktree so local main is never dirtied.

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/liliang-cn/superleo/internal/debate"
)

const (
	handoffPatchMaxBytes    = 512 << 10 // 512 KiB max git diff transferred over agent link
	handoffFileMaxBytes     = 64 << 10  // 64 KiB max per untracked text file
	handoffUntrackedMax     = 24
	handoffUntrackedTotMax  = 256 << 10
	handoffSnapshotTimeout  = 15 * time.Second
)

// HandoffFile is one small untracked UTF-8 text file carried across machines.
type HandoffFile struct {
	Path    string `json:"path"`
	Content string `json:"content"`
}

// WorkspaceSnapshot is a read-only snapshot of a coding workspace's git state
// and uncommitted diff, safe to transfer over the agent link.
type WorkspaceSnapshot struct {
	Cwd            string        `json:"cwd"`
	HomeRel        string        `json:"homeRel,omitempty"`
	IsGit          bool          `json:"isGit"`
	RepoRoot       string        `json:"repoRoot,omitempty"`
	RepoName       string        `json:"repoName,omitempty"`
	RemoteURL      string        `json:"remoteUrl,omitempty"`
	Branch         string        `json:"branch,omitempty"`
	HeadSHA        string        `json:"headSha,omitempty"`
	StatusShort    string        `json:"statusShort,omitempty"`
	DirtyFiles     int           `json:"dirtyFiles,omitempty"`
	Patch          string        `json:"patch,omitempty"`
	PatchTruncated bool          `json:"patchTruncated,omitempty"`
	Untracked      []HandoffFile `json:"untracked,omitempty"`
}

// HandoffTarget describes one candidate agent that can take over a session.
type HandoffTarget struct {
	Agent       string `json:"agent"`
	CLI         string `json:"cli"`
	Label       string `json:"label"`
	Machine     string `json:"machine"` // "" for this Mac, else linked machine name
	Mode        string `json:"mode"`    // "same-machine", "cross-machine-worktree", "context-only"
	LocalRepo   string `json:"localRepo,omitempty"`
	Limited     bool   `json:"limited,omitempty"`
	LimitReason string `json:"limitReason,omitempty"`
	Recommended bool   `json:"recommended,omitempty"`
}

// HandoffPreviewInfo is returned before executing a handoff so the UI can show
// the source session, workspace diff status, and ranked target agents.
type HandoffPreviewInfo struct {
	SourceID      string          `json:"sourceId"`
	SourceKind    string          `json:"sourceKind"` // "terminal", "superleo", "agent"
	SourceAgent   string          `json:"sourceAgent"`
	SourceMachine string          `json:"sourceMachine,omitempty"`
	SourceTitle   string          `json:"sourceTitle,omitempty"`
	SourceCwd     string          `json:"sourceCwd,omitempty"`
	RepoName      string          `json:"repoName,omitempty"`
	Branch        string          `json:"branch,omitempty"`
	DirtyFiles    int             `json:"dirtyFiles,omitempty"`
	MatchedRepo   string          `json:"matchedRepo,omitempty"`
	Targets       []HandoffTarget `json:"targets"`
}

// HandoffRequest executes a coding session handoff.
type HandoffRequest struct {
	SourceID    string `json:"sourceId"`
	SourceAgent string `json:"sourceAgent"`
	TargetAgent string `json:"targetAgent"`
	TargetModel string `json:"targetModel,omitempty"`
	Instruction string `json:"instruction,omitempty"`
	SyncDiff    bool   `json:"syncDiff"`
	Ask         bool   `json:"ask"`
}

// HandoffResult summarizes the newly started continuation run and any workspace sync.
type HandoffResult struct {
	Run             CLIRun `json:"run"`
	ThreadID        string `json:"threadId"`
	ConversationID  string `json:"conversationId"`
	TargetAgent     string `json:"targetAgent"`
	Mode            string `json:"mode"` // "same-machine", "cross-machine-worktree", "context-only"
	TargetCwd       string `json:"targetCwd,omitempty"`
	WorktreeBranch  string `json:"worktreeBranch,omitempty"`
	RepoRoot        string `json:"repoRoot,omitempty"`
	SyncNote        string `json:"syncNote,omitempty"`
	PatchApplied    bool   `json:"patchApplied,omitempty"`
	UntrackedCopied int    `json:"untrackedCopied,omitempty"`
}

// WorkspaceSnapshot inspects a directory on this machine (git root, remote,
// branch, status, unified diff vs HEAD, and small untracked text files).
func (a *App) WorkspaceSnapshot(cwd string) (WorkspaceSnapshot, error) {
	cwd = strings.TrimSpace(cwd)
	if cwd == "" {
		return WorkspaceSnapshot{}, errors.New("workspace directory is empty")
	}
	abs, err := filepath.Abs(cliExpandHome(cwd))
	if err != nil {
		return WorkspaceSnapshot{}, err
	}
	snap := WorkspaceSnapshot{Cwd: abs}
	if home, err := os.UserHomeDir(); err == nil {
		if rel, err := filepath.Rel(home, abs); err == nil && rel != "." && !strings.HasPrefix(rel, "..") {
			snap.HomeRel = filepath.ToSlash(rel)
		}
	}
	if st, err := os.Stat(abs); err != nil || !st.IsDir() {
		return snap, nil
	}
	root, err := debate.GitRun(abs, nil, "rev-parse", "--show-toplevel")
	if err != nil || strings.TrimSpace(root) == "" {
		snap.RepoName = filepath.Base(abs)
		return snap, nil
	}
	snap.IsGit = true
	snap.RepoRoot = strings.TrimSpace(root)
	snap.RepoName = filepath.Base(snap.RepoRoot)
	if home, err := os.UserHomeDir(); err == nil {
		if rel, err := filepath.Rel(home, snap.RepoRoot); err == nil && rel != "." && !strings.HasPrefix(rel, "..") {
			snap.HomeRel = filepath.ToSlash(rel)
		}
	}
	if remote, err := debate.GitRun(snap.RepoRoot, nil, "remote", "get-url", "origin"); err == nil {
		snap.RemoteURL = strings.TrimSpace(remote)
	}
	if br, err := debate.GitRun(snap.RepoRoot, nil, "rev-parse", "--abbrev-ref", "HEAD"); err == nil {
		snap.Branch = strings.TrimSpace(br)
	}
	if sha, err := debate.GitRun(snap.RepoRoot, nil, "rev-parse", "--short", "HEAD"); err == nil {
		snap.HeadSHA = strings.TrimSpace(sha)
	}
	if st, err := debate.GitRun(snap.RepoRoot, nil, "status", "--short"); err == nil {
		snap.StatusShort = strings.TrimSpace(st)
		if snap.StatusShort != "" {
			snap.DirtyFiles = len(strings.Split(snap.StatusShort, "\n"))
		}
	}
	// Capture tracked staged + unstaged modifications against HEAD.
	if diffOut, err := gitRunRaw(snap.RepoRoot, "diff", "HEAD", "--binary=no"); err == nil {
		if len(diffOut) > handoffPatchMaxBytes {
			snap.Patch = string(diffOut[:handoffPatchMaxBytes])
			snap.PatchTruncated = true
		} else {
			snap.Patch = string(diffOut)
		}
	} else if diffOut, err := gitRunRaw(snap.RepoRoot, "diff"); err == nil {
		if len(diffOut) > handoffPatchMaxBytes {
			snap.Patch = string(diffOut[:handoffPatchMaxBytes])
			snap.PatchTruncated = true
		} else {
			snap.Patch = string(diffOut)
		}
	}
	// Capture small untracked non-ignored text files.
	if untrackedRaw, err := debate.GitRun(snap.RepoRoot, nil, "ls-files", "--others", "--exclude-standard"); err == nil {
		total := 0
		for _, line := range strings.Split(strings.TrimSpace(untrackedRaw), "\n") {
			rel := strings.TrimSpace(line)
			if rel == "" || strings.HasPrefix(rel, "..") || filepath.IsAbs(rel) {
				continue
			}
			if len(snap.Untracked) >= handoffUntrackedMax || total >= handoffUntrackedTotMax {
				break
			}
			full := filepath.Join(snap.RepoRoot, filepath.FromSlash(rel))
			fi, err := os.Stat(full)
			if err != nil || !fi.Mode().IsRegular() || fi.Size() > handoffFileMaxBytes {
				continue
			}
			data, err := os.ReadFile(full)
			if err != nil || bytes.IndexByte(data, 0) >= 0 || !utf8.Valid(data) {
				continue
			}
			if total+len(data) > handoffUntrackedTotMax {
				continue
			}
			total += len(data)
			snap.Untracked = append(snap.Untracked, HandoffFile{Path: rel, Content: string(data)})
		}
	}
	return snap, nil
}

func gitRunRaw(dir string, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "git", args...)
	cmd.Dir = dir
	return cmd.Output()
}

func (a *App) fetchWorkspaceSnapshot(machine, cwd string) WorkspaceSnapshot {
	cwd = strings.TrimSpace(cwd)
	if cwd == "" {
		return WorkspaceSnapshot{}
	}
	machine = strings.TrimSpace(machine)
	if machine == "" || isCoreMachine(machine) {
		snap, _ := a.WorkspaceSnapshot(cwd)
		return snap
	}
	c := a.agents().get(machine)
	if c == nil {
		return WorkspaceSnapshot{Cwd: cwd}
	}
	ctx, cancel := context.WithTimeout(context.Background(), handoffSnapshotTimeout)
	defer cancel()
	var out WorkspaceSnapshot
	if err := c.call(ctx, "WorkspaceSnapshot", []any{cwd}, &out); err != nil {
		return WorkspaceSnapshot{Cwd: cwd}
	}
	return out
}

func normalizeGitRemote(raw string) string {
	raw = strings.TrimSpace(strings.ToLower(raw))
	raw = strings.TrimSuffix(raw, ".git")
	if raw == "" {
		return ""
	}
	// git@github.com:org/repo -> github.com/org/repo
	if strings.HasPrefix(raw, "git@") {
		raw = strings.TrimPrefix(raw, "git@")
		raw = strings.Replace(raw, ":", "/", 1)
		return strings.Trim(raw, "/")
	}
	if u, err := url.Parse(raw); err == nil && u.Host != "" {
		return strings.Trim(u.Host+u.Path, "/")
	}
	return strings.Trim(raw, "/")
}

// findMatchingLocalRepo finds the local Git repository on this Mac matching a
// remote workspace snapshot (by normalized origin URL, identical path under
// $HOME, or repository basename).
func (a *App) findMatchingLocalRepo(snap WorkspaceSnapshot) string {
	if snap.Cwd == "" && snap.RepoName == "" && snap.RemoteURL == "" {
		return ""
	}
	home, _ := os.UserHomeDir()
	// Candidate directories to check.
	seen := map[string]bool{}
	var candidates []string
	addCand := func(p string) {
		p = strings.TrimSpace(p)
		if p == "" {
			return
		}
		abs, err := filepath.Abs(cliExpandHome(p))
		if err != nil {
			return
		}
		if st, err := os.Stat(abs); err != nil || !st.IsDir() {
			return
		}
		if root, err := debate.GitRun(abs, nil, "rev-parse", "--show-toplevel"); err == nil {
			abs = strings.TrimSpace(root)
		} else {
			return
		}
		if !seen[abs] {
			seen[abs] = true
			candidates = append(candidates, abs)
		}
	}

	// 1. Exact same relative path under $HOME (e.g. ~/Things/dev/lang/qilang/qi).
	if home != "" && snap.HomeRel != "" {
		addCand(filepath.Join(home, filepath.FromSlash(snap.HomeRel)))
	}
	// 2. Same absolute path if it exists locally.
	if snap.RepoRoot != "" {
		addCand(snap.RepoRoot)
	}
	if snap.Cwd != "" {
		addCand(snap.Cwd)
	}
	// 3. Known local coding projects.
	for _, p := range a.CodingProjects() {
		if p.IsGit {
			addCand(firstNonEmpty(p.RepoRoot, p.Path))
		}
	}

	wantRemote := normalizeGitRemote(snap.RemoteURL)
	if wantRemote != "" {
		for _, c := range candidates {
			if r, err := debate.GitRun(c, nil, "remote", "get-url", "origin"); err == nil {
				if normalizeGitRemote(r) == wantRemote {
					return c
				}
			}
		}
	}
	if home != "" && snap.HomeRel != "" {
		exact := filepath.Join(home, filepath.FromSlash(snap.HomeRel))
		if root, err := debate.GitRun(exact, nil, "rev-parse", "--show-toplevel"); err == nil && strings.TrimSpace(root) != "" {
			return strings.TrimSpace(root)
		}
	}
	if snap.RepoName != "" {
		for _, c := range candidates {
			if strings.EqualFold(filepath.Base(c), snap.RepoName) {
				return c
			}
		}
	}
	return ""
}

type handoffSource struct {
	id      string
	kind    string // "terminal", "superleo", "agent"
	machine string
	cli     string
	agent   string
	session string
	thread  string
	title   string
	cwd     string
	branch  string
	runs    []CLIRun
	log     *SessionLog
}

func (a *App) resolveHandoffSource(sourceID, sourceAgent string) handoffSource {
	sourceID = strings.TrimSpace(sourceID)
	sourceAgent = strings.TrimSpace(sourceAgent)

	// If no explicit sourceID was given, pick the newest active session for sourceAgent.
	if sourceID == "" && sourceAgent != "" {
		cli, host, remote := splitRemoteCLI(sourceAgent)
		if !remote {
			cli = sourceAgent
			host = ""
		}
		for _, s := range a.CodingSessions() {
			sCLI := s.CLI
			if s.Machine != "" {
				sCLI = strings.TrimSuffix(sCLI, "."+s.Machine)
			}
			if strings.EqualFold(sCLI, cli) && strings.EqualFold(s.Machine, host) {
				if s.Source == "terminal" && s.Session != "" {
					sourceID = termID(s.Machine, sCLI, s.Session)
					break
				}
				if s.Source == "superleo" && s.Run != "" {
					if d, err := a.CLIRunDetail(s.Run); err == nil && d.Thread != "" {
						sourceID = "cli:" + d.Thread
						break
					}
				}
			}
		}
	}

	if strings.HasPrefix(sourceID, "term:") {
		parts := strings.SplitN(strings.TrimPrefix(sourceID, "term:"), "|", 3)
		if len(parts) == 3 {
			machine, cli, sess := parts[0], parts[1], parts[2]
			agent := cli
			if machine != "" {
				agent = cli + "." + machine
			}
			src := handoffSource{
				id: sourceID, kind: "terminal", machine: machine, cli: cli, agent: agent, session: sess,
			}
			if log, err := a.CodingSessionLog(machine, cli, sess); err == nil {
				src.log = &log
				src.cwd = log.Cwd
			}
			for _, s := range a.CodingSessions() {
				if s.Source == "terminal" && s.Machine == machine && s.CLI == cli && s.Session == sess {
					src.title = firstNonEmpty(s.Project, s.Title, cli+" session")
					break
				}
			}
			if src.title == "" && src.cwd != "" {
				src.title = filepath.Base(src.cwd)
			}
			return src
		}
	}

	threadID := strings.TrimPrefix(sourceID, "cli:")
	if threadID != "" {
		s := a.cliStore()
		s.mu.Lock()
		var rs []CLIRun
		for _, r := range s.runs {
			if r.Thread == threadID {
				rs = append(rs, *r)
			}
		}
		s.mu.Unlock()
		if len(rs) > 0 {
			sort.Slice(rs, func(i, j int) bool { return rs[i].Started.Before(rs[j].Started) })
			last := rs[len(rs)-1]
			cli := last.Agent
			if last.Remote != "" {
				cli = strings.TrimSuffix(cli, "."+last.Remote)
			}
			return handoffSource{
				id: "cli:" + threadID, kind: "superleo", machine: last.Remote, cli: cli, agent: last.Agent,
				thread: threadID, title: cliClip(rs[0].Prompt, 80), cwd: last.Cwd, branch: last.Branch, runs: rs,
			}
		}
	}

	// Fallback: bare agent handoff (no prior session found).
	cli, host, remote := splitRemoteCLI(sourceAgent)
	if !remote {
		cli = sourceAgent
		host = ""
	}
	return handoffSource{
		id: sourceID, kind: "agent", machine: host, cli: cli, agent: sourceAgent,
	}
}

// HandoffPreview inspects a source conversation/agent and returns ranked
// target coding agents along with whether each handoff will share the same
// machine's files or sync uncommitted diffs into an isolated local worktree.
func (a *App) HandoffPreview(sourceID, sourceAgent string) HandoffPreviewInfo {
	src := a.resolveHandoffSource(sourceID, sourceAgent)
	snap := a.fetchWorkspaceSnapshot(src.machine, src.cwd)
	matchedLocal := ""
	if src.machine != "" && snap.Cwd != "" {
		matchedLocal = a.findMatchingLocalRepo(snap)
	}

	fleet := a.CodingFleet()
	targets := []HandoffTarget{}
	seen := map[string]bool{}
	addTarget := func(agent, cli, label, machine string) {
		if agent == "" || seen[agent] {
			return
		}
		// Skip the exact source agent we're handing off FROM.
		if strings.EqualFold(cli, src.cli) && strings.EqualFold(machine, src.machine) {
			return
		}
		seen[agent] = true
		mode := "context-only"
		localRepo := ""
		if strings.EqualFold(machine, src.machine) {
			mode = "same-machine"
		} else if machine == "" && matchedLocal != "" {
			mode = "cross-machine-worktree"
			localRepo = matchedLocal
		}
		t := HandoffTarget{
			Agent:     agent,
			CLI:       cli,
			Label:     label,
			Machine:   machine,
			Mode:      mode,
			LocalRepo: localRepo,
		}
		if cli == "claude" || cli == "codex" {
			st := a.CLIPlanStatus(agent)
			if st.Limited {
				t.Limited = true
				t.LimitReason = firstNonEmpty(st.LimitReason, st.LimitKind+" limit reached")
			}
		}
		targets = append(targets, t)
	}

	// Remote machine CLIs first (to highlight same-machine continuation).
	for _, m := range fleet.Machines {
		if !m.Online {
			continue
		}
		for _, cli := range m.CLIs {
			addTarget(cli+"."+m.Name, cli, agentLabel(cli), m.Name)
		}
	}
	// Local machine CLIs on this Mac.
	for _, l := range fleet.Local {
		if l.Installed && !l.Off {
			addTarget(l.ID, l.ID, firstNonEmpty(l.Name, agentLabel(l.ID)), "")
		}
	}

	// Rank: non-limited first; then same-machine, then cross-machine-worktree
	// (preferring agy, codex, grok), then context-only.
	cliRank := func(cli string) int {
		switch cli {
		case "agy":
			return 0
		case "codex":
			return 1
		case "grok":
			return 2
		case "claude":
			return 3
		default:
			return 10
		}
	}
	modeRank := func(m string) int {
		switch m {
		case "same-machine":
			return 0
		case "cross-machine-worktree":
			return 1
		default:
			return 2
		}
	}
	sort.SliceStable(targets, func(i, j int) bool {
		if targets[i].Limited != targets[j].Limited {
			return !targets[i].Limited
		}
		mi, mj := modeRank(targets[i].Mode), modeRank(targets[j].Mode)
		if mi != mj {
			return mi < mj
		}
		ri, rj := cliRank(targets[i].CLI), cliRank(targets[j].CLI)
		if ri != rj {
			return ri < rj
		}
		return targets[i].Agent < targets[j].Agent
	})

	// Mark the top same-machine target and top local cross-machine target as recommended.
	gotSame, gotLocal := false, false
	for i := range targets {
		if targets[i].Limited {
			continue
		}
		if targets[i].Mode == "same-machine" && !gotSame {
			targets[i].Recommended = true
			gotSame = true
		} else if targets[i].Machine == "" && !gotLocal {
			targets[i].Recommended = true
			gotLocal = true
		}
	}

	repoFallback := ""
	if src.cwd != "" {
		repoFallback = filepath.Base(src.cwd)
	}
	return HandoffPreviewInfo{
		SourceID:      src.id,
		SourceKind:    src.kind,
		SourceAgent:   src.agent,
		SourceMachine: src.machine,
		SourceTitle:   src.title,
		SourceCwd:     src.cwd,
		RepoName:      firstNonEmpty(snap.RepoName, repoFallback),
		Branch:        firstNonEmpty(snap.Branch, src.branch),
		DirtyFiles:    snap.DirtyFiles,
		MatchedRepo:   matchedLocal,
		Targets:       targets,
	}
}

// HandoffCodingSession hands off a terminal session or SuperLeo coding thread
// to another agent (same-machine shared workspace OR cross-machine diff sync
// into an isolated local Git worktree on this Mac).
func (a *App) HandoffCodingSession(req HandoffRequest) (HandoffResult, error) {
	targetAgent := strings.TrimSpace(req.TargetAgent)
	if targetAgent == "" {
		return HandoffResult{}, errors.New("target agent is required")
	}
	src := a.resolveHandoffSource(req.SourceID, req.SourceAgent)
	targetCLI, targetMachine, targetRemote := splitRemoteCLI(targetAgent)
	if !targetRemote {
		targetCLI = targetAgent
		targetMachine = ""
	}
	_ = targetCLI

	snap := a.fetchWorkspaceSnapshot(src.machine, src.cwd)

	mode := "context-only"
	targetCwd := ""
	worktree := false
	worktreeBranch := ""
	repoRoot := ""
	syncNote := ""
	patchApplied := false
	untrackedCopied := 0

	if strings.EqualFold(src.machine, targetMachine) {
		mode = "same-machine"
		targetCwd = src.cwd
		if targetCwd != "" {
			syncNote = fmt.Sprintf("Continuing directly in shared workspace %s", targetCwd)
		}
	} else if targetMachine == "" {
		matchedRepo := a.findMatchingLocalRepo(snap)
		if matchedRepo != "" && req.SyncDiff {
			mode = "cross-machine-worktree"
			repoRoot = matchedRepo
			wtBranch := fmt.Sprintf("handoff/%s-%s", sanitizeBranchToken(firstNonEmpty(src.machine, "remote")), time.Now().Format("0102-1504"))
			wt, err := a.CodingWorktreeCreate(matchedRepo, wtBranch, "")
			if err != nil {
				return HandoffResult{}, fmt.Errorf("create local handoff worktree: %w", err)
			}
			worktree = true
			targetCwd = wt.Path
			worktreeBranch = wt.Branch
			repoRoot = wt.RepoRoot

			var notes []string
			if strings.TrimSpace(snap.Patch) != "" {
				if err := applyHandoffPatch(wt.Path, snap.Patch); err == nil {
					patchApplied = true
					notes = append(notes, "applied uncommitted git diff cleanly")
				} else {
					// Never fail the handoff on diverged base commits: save patch file for the target agent.
					_ = os.WriteFile(filepath.Join(wt.Path, ".superleo-handoff.patch"), []byte(snap.Patch), 0o644)
					notes = append(notes, "base commits diverged; saved .superleo-handoff.patch in worktree for agent to reconcile")
				}
			}
			for _, f := range snap.Untracked {
				if err := writeHandoffUntracked(wt.Path, f); err == nil {
					untrackedCopied++
				}
			}
			if untrackedCopied > 0 {
				notes = append(notes, fmt.Sprintf("copied %d untracked file(s)", untrackedCopied))
			}
			if len(notes) == 0 {
				notes = append(notes, fmt.Sprintf("source workspace was clean; created isolated worktree %s", wt.Branch))
			}
			syncNote = strings.Join(notes, "; ")
		} else if matchedRepo != "" {
			targetCwd = matchedRepo
			syncNote = fmt.Sprintf("Opened matching local repository %s (without copying remote diff)", matchedRepo)
		}
	}

	prompt := buildHandoffPrompt(a, src, snap, mode, syncNote, req.Instruction)

	run, err := a.startCLIRun(cliStart{
		Agent:    targetAgent,
		Prompt:   prompt,
		Cwd:      targetCwd,
		Model:    strings.TrimSpace(req.TargetModel),
		Ask:      req.Ask,
		Worktree: worktree,
		Branch:   worktreeBranch,
		RepoRoot: repoRoot,
		Origin:   "a page",
	})
	if err != nil {
		if worktree && targetCwd != "" {
			_ = a.CodingWorktreeRemove(targetCwd, true)
		}
		return HandoffResult{}, err
	}

	return HandoffResult{
		Run:             run,
		ThreadID:        run.Thread,
		ConversationID:  "cli:" + run.Thread,
		TargetAgent:     targetAgent,
		Mode:            mode,
		TargetCwd:       firstNonEmpty(run.Cwd, targetCwd),
		WorktreeBranch:  worktreeBranch,
		RepoRoot:        repoRoot,
		SyncNote:        syncNote,
		PatchApplied:    patchApplied,
		UntrackedCopied: untrackedCopied,
	}, nil
}

func sanitizeBranchToken(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(strings.TrimSpace(s)) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '-' {
			b.WriteRune(r)
		}
	}
	out := strings.Trim(b.String(), "-")
	if out == "" {
		return "session"
	}
	if len(out) > 18 {
		out = out[:18]
	}
	return out
}

func applyHandoffPatch(worktreeDir, patch string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "git", "apply", "--3way", "--whitespace=nowarn")
	cmd.Dir = worktreeDir
	cmd.Stdin = strings.NewReader(patch)
	out, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("%v: %s", err, strings.TrimSpace(string(out)))
	}
	return nil
}

func writeHandoffUntracked(worktreeDir string, f HandoffFile) error {
	rel := filepath.Clean(filepath.FromSlash(strings.TrimSpace(f.Path)))
	if rel == "" || rel == "." || filepath.IsAbs(rel) || strings.HasPrefix(rel, "..") {
		return errors.New("unsafe relative path")
	}
	dst := filepath.Join(worktreeDir, rel)
	check, err := filepath.Rel(worktreeDir, dst)
	if err != nil || strings.HasPrefix(check, "..") {
		return errors.New("path escapes worktree")
	}
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return err
	}
	return os.WriteFile(dst, []byte(f.Content), 0o644)
}

func buildHandoffPrompt(a *App, src handoffSource, snap WorkspaceSnapshot, mode, syncNote, instruction string) string {
	var b strings.Builder
	fromLabel := firstNonEmpty(src.agent, src.cli, "previous coding agent")
	fmt.Fprintf(&b, "You are taking over a coding session handed off from %s.\n", fromLabel)
	if src.cwd != "" {
		fmt.Fprintf(&b, "Original workspace: %s", src.cwd)
		if src.machine != "" {
			fmt.Fprintf(&b, " (on %s)", src.machine)
		}
		b.WriteByte('\n')
	}
	if snap.Branch != "" {
		fmt.Fprintf(&b, "Original git branch: %s", snap.Branch)
		if snap.HeadSHA != "" {
			fmt.Fprintf(&b, " @ %s", snap.HeadSHA)
		}
		b.WriteByte('\n')
	}
	if syncNote != "" {
		fmt.Fprintf(&b, "Workspace sync (%s): %s\n", mode, syncNote)
	}

	// Recent conversation turns from either terminal log or SuperLeo runs.
	if src.log != nil && len(src.log.Events) > 0 {
		turns := logTurns(src.log.Events)
		if len(turns) > 8 {
			turns = turns[len(turns)-8:]
		}
		if len(turns) > 0 {
			b.WriteString("\nRecent conversation & progress from the previous session:\n")
			for _, turn := range turns {
				role := "User"
				if turn.Role == "assistant" {
					role = "Previous agent"
				}
				if len(turn.Steps) > 0 {
					tailSteps := turn.Steps
					if len(tailSteps) > 6 {
						tailSteps = tailSteps[len(tailSteps)-6:]
					}
					fmt.Fprintf(&b, "- %s tools: %s\n", role, strings.Join(tailSteps, "; "))
				}
				if txt := strings.TrimSpace(turn.Content); txt != "" {
					fmt.Fprintf(&b, "- %s: %s\n", role, cliClip(txt, 500))
				}
			}
		}
	} else if len(src.runs) > 0 {
		start := 0
		if len(src.runs) > 4 {
			start = len(src.runs) - 4
		}
		b.WriteString("\nRecent turns from the previous thread:\n")
		for _, r := range src.runs[start:] {
			fmt.Fprintf(&b, "- User (%s): %s\n", r.Agent, cliClip(r.Prompt, 350))
			ans := strings.TrimSpace(firstNonEmpty(r.Summary, a.lastAnswer(r.ID), r.Error))
			if ans != "" {
				fmt.Fprintf(&b, "  Result: %s\n", cliClip(ans, 500))
			}
		}
	}

	if snap.StatusShort != "" {
		fmt.Fprintf(&b, "\nSource git status:\n%s\n", cliClip(snap.StatusShort, 800))
	}
	if mode == "context-only" && strings.TrimSpace(snap.Patch) != "" {
		fmt.Fprintf(&b, "\nSource uncommitted diff excerpt:\n```diff\n%s\n```\n", cliClip(snap.Patch, 2500))
	}

	ins := strings.TrimSpace(instruction)
	if ins == "" {
		ins = "Continue cleanly from where the previous agent stopped. First verify the current workspace state and any synced changes, then complete the remaining work."
	}
	fmt.Fprintf(&b, "\nInstruction:\n%s", ins)
	return b.String()
}
