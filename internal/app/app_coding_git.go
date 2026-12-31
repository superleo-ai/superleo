package app

// Developer-grade Git, Worktree, Project & Editor integrations for the Coding
// Workbench (/coding). Every directory passed in is checked against the same
// workspace + allowed roots boundary as CLI runs (plus SuperLeo-managed
// worktrees and explicitly pinned coding projects).

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/liliang-cn/superleo/internal/backend"
	"github.com/liliang-cn/superleo/internal/debate"
)

// CodingProject is a repository or workspace folder shown in the Coding sidebar.
type CodingProject struct {
	Path      string `json:"path"`
	Name      string `json:"name"`
	Pinned    bool   `json:"pinned"`
	IsGit     bool   `json:"isGit"`
	RepoRoot  string `json:"repoRoot,omitempty"`
	Branch    string `json:"branch,omitempty"`
	Dirty     int    `json:"dirty"`
	Ahead     int    `json:"ahead"`
	Behind    int    `json:"behind"`
	Worktrees int    `json:"worktrees"`
}

// CodingGitFile is one changed or untracked file in a repository.
type CodingGitFile struct {
	Path      string `json:"path"`
	OldPath   string `json:"oldPath,omitempty"`
	Status    string `json:"status"`
	Staged    bool   `json:"staged"`
	Unstaged  bool   `json:"unstaged"`
	Untracked bool   `json:"untracked"`
	Add       int    `json:"add"`
	Del       int    `json:"del"`
	Binary    bool   `json:"binary,omitempty"`
}

// CodingGitPR describes a GitHub pull request linked to the current branch.
type CodingGitPR struct {
	Number int    `json:"number"`
	Title  string `json:"title"`
	URL    string `json:"url"`
	State  string `json:"state"`
	Draft  bool   `json:"draft,omitempty"`
}

// CodingGitSnapshot is the live Git status of a coding thread's directory.
type CodingGitSnapshot struct {
	IsGit        bool            `json:"isGit"`
	Cwd          string          `json:"cwd"`
	RepoRoot     string          `json:"repoRoot,omitempty"`
	MainRepoRoot string          `json:"mainRepoRoot,omitempty"`
	IsWorktree   bool            `json:"isWorktree,omitempty"`
	Branch       string          `json:"branch,omitempty"`
	Upstream     string          `json:"upstream,omitempty"`
	Head         string          `json:"head,omitempty"`
	HeadSubject  string          `json:"headSubject,omitempty"`
	Ahead        int             `json:"ahead"`
	Behind       int             `json:"behind"`
	Files        []CodingGitFile `json:"files"`
	TotalAdd     int             `json:"totalAdd"`
	TotalDel     int             `json:"totalDel"`
	HasGH        bool            `json:"hasGh"`
	PR           *CodingGitPR    `json:"pr,omitempty"`
}

// CodingGitDiffResult is a unified diff payload with summary stats.
type CodingGitDiffResult struct {
	Diff      string `json:"diff"`
	Truncated bool   `json:"truncated,omitempty"`
	Files     int    `json:"files"`
	Add       int    `json:"add"`
	Del       int    `json:"del"`
}

// CodingGitBranch is one local Git branch.
type CodingGitBranch struct {
	Name      string `json:"name"`
	Current   bool   `json:"current"`
	Upstream  string `json:"upstream,omitempty"`
	Worktree  string `json:"worktree,omitempty"`
	UpdatedAt string `json:"updatedAt,omitempty"`
}

// CodingGitCommitResult is returned after a commit (and optional push).
type CodingGitCommitResult struct {
	SHA     string `json:"sha"`
	Subject string `json:"subject"`
	Pushed  bool   `json:"pushed"`
	Output  string `json:"output,omitempty"`
}

// CodingWorktreeInfo describes one Git worktree.
type CodingWorktreeInfo struct {
	Path       string `json:"path"`
	RepoRoot   string `json:"repoRoot"`
	Branch     string `json:"branch"`
	BaseBranch string `json:"baseBranch,omitempty"`
	Head       string `json:"head,omitempty"`
	IsMain     bool   `json:"isMain,omitempty"`
	Managed    bool   `json:"managed,omitempty"`
}

// CodingOpenTarget is an installed editor, terminal, or file browser that can
// open a coding workspace.
type CodingOpenTarget struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Kind  string `json:"kind"` // editor, terminal, files
}

// CodingThreadStart is the rich request for starting a coding thread from the
// Coding Workbench (with optional Git worktree isolation and model override).
type CodingThreadStart struct {
	Agent      string `json:"agent"`
	Prompt     string `json:"prompt"`
	Cwd        string `json:"cwd"`
	Model      string `json:"model"`
	Ask        bool   `json:"ask"`
	Worktree   bool   `json:"worktree"`
	Branch     string `json:"branch"`
	BaseBranch string `json:"baseBranch"`
}

const (
	codingDiffMaxBytes = 512 << 10
	codingPRCacheTTL   = 25 * time.Second
)

type codingPRCacheEntry struct {
	at time.Time
	pr *CodingGitPR
}

var (
	codingProjectsMu sync.Mutex
	codingPRMu       sync.Mutex
	codingPRCache    = map[string]codingPRCacheEntry{}
)

func codingProjectsPath() string {
	return filepath.Join(backend.DataDir(), "coding-projects.json")
}

func codingWorktreesDir() string {
	return filepath.Join(backend.DataDir(), "worktrees")
}

func normalizeDirPath(p string) string {
	p = strings.TrimSpace(p)
	if p == "" {
		return ""
	}
	abs, err := filepath.Abs(cliExpandHome(p))
	if err != nil {
		return ""
	}
	if real, err := filepath.EvalSymlinks(abs); err == nil {
		return real
	}
	return abs
}

func loadPinnedCodingProjects() []string {
	codingProjectsMu.Lock()
	defer codingProjectsMu.Unlock()
	raw, err := os.ReadFile(codingProjectsPath())
	if err != nil {
		return nil
	}
	var list []string
	if json.Unmarshal(raw, &list) != nil {
		return nil
	}
	out := make([]string, 0, len(list))
	seen := map[string]bool{}
	for _, p := range list {
		n := normalizeDirPath(p)
		if n == "" || seen[n] {
			continue
		}
		if st, err := os.Stat(n); err == nil && st.IsDir() {
			seen[n] = true
			out = append(out, n)
		}
	}
	return out
}

func savePinnedCodingProjects(list []string) error {
	codingProjectsMu.Lock()
	defer codingProjectsMu.Unlock()
	if err := os.MkdirAll(backend.DataDir(), 0o700); err != nil {
		return err
	}
	raw, err := json.MarshalIndent(list, "", "  ")
	if err != nil {
		return err
	}
	tmp := codingProjectsPath() + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, codingProjectsPath())
}

// isManagedCodingWorktree reports whether dir lies inside SuperLeo's managed
// worktree directory (<data>/worktrees).
func isManagedCodingWorktree(dir string) bool {
	wtRoot := normalizeDirPath(codingWorktreesDir())
	if wtRoot == "" {
		return false
	}
	return dir == wtRoot || strings.HasPrefix(dir, wtRoot+string(filepath.Separator))
}

// isPinnedCodingDir reports whether dir lies inside any user-pinned project.
func isPinnedCodingDir(dir string) bool {
	for _, root := range loadPinnedCodingProjects() {
		if dir == root || strings.HasPrefix(dir, root+string(filepath.Separator)) {
			return true
		}
	}
	return false
}

// codingDir validates that raw points to an existing directory inside allowed
// CLI roots, a SuperLeo worktree, or a pinned coding project.
func (a *App) codingDir(raw string) (string, error) {
	a.mu.Lock()
	var roots []string
	if a.settings != nil {
		roots = append([]string(nil), a.settings.ExternalAgents.Roots...)
	}
	a.mu.Unlock()
	return a.cliCwd(raw, roots)
}

// gitRepoRoots returns (repoRoot, mainRepoRoot, isWorktree).
func gitRepoRoots(dir string) (string, string, bool) {
	top, err := debate.GitRun(dir, nil, "rev-parse", "--show-toplevel")
	if err != nil {
		return "", "", false
	}
	repoRoot := normalizeDirPath(strings.TrimSpace(top))
	if repoRoot == "" {
		return "", "", false
	}
	gitDirRaw, err1 := debate.GitRun(dir, nil, "rev-parse", "--git-dir")
	commonDirRaw, err2 := debate.GitRun(dir, nil, "rev-parse", "--git-common-dir")
	if err1 != nil || err2 != nil {
		return repoRoot, repoRoot, false
	}
	absGit := strings.TrimSpace(gitDirRaw)
	if !filepath.IsAbs(absGit) {
		absGit = filepath.Join(dir, absGit)
	}
	absCommon := strings.TrimSpace(commonDirRaw)
	if !filepath.IsAbs(absCommon) {
		absCommon = filepath.Join(dir, absCommon)
	}
	absGit = normalizeDirPath(absGit)
	absCommon = normalizeDirPath(absCommon)
	if absGit != "" && absCommon != "" && absGit != absCommon {
		mainRoot := filepath.Dir(absCommon)
		if filepath.Base(absCommon) == ".git" {
			return repoRoot, mainRoot, true
		}
		return repoRoot, mainRoot, true
	}
	return repoRoot, repoRoot, false
}

func gitCurrentBranch(dir string) string {
	out, err := debate.GitRun(dir, nil, "symbolic-ref", "--short", "-q", "HEAD")
	if err == nil && strings.TrimSpace(out) != "" {
		return strings.TrimSpace(out)
	}
	out, err = debate.GitRun(dir, nil, "rev-parse", "--short", "HEAD")
	if err == nil && strings.TrimSpace(out) != "" {
		return strings.TrimSpace(out)
	}
	return ""
}

func gitQuickSummary(dir string) (branch string, dirty, ahead, behind, worktrees int, isGit bool, repoRoot string) {
	root, mainRoot, isWT := gitRepoRoots(dir)
	if root == "" {
		return "", 0, 0, 0, 0, false, ""
	}
	isGit = true
	repoRoot = mainRoot
	if !isWT {
		repoRoot = root
	}
	out, err := debate.GitRun(dir, nil, "status", "--porcelain=v2", "--branch")
	if err == nil {
		for _, line := range strings.Split(out, "\n") {
			switch {
			case strings.HasPrefix(line, "# branch.head "):
				b := strings.TrimSpace(strings.TrimPrefix(line, "# branch.head "))
				if b != "(detached)" {
					branch = b
				}
			case strings.HasPrefix(line, "# branch.ab "):
				parts := strings.Fields(strings.TrimPrefix(line, "# branch.ab "))
				for _, p := range parts {
					if strings.HasPrefix(p, "+") {
						ahead, _ = strconv.Atoi(p[1:])
					} else if strings.HasPrefix(p, "-") {
						behind, _ = strconv.Atoi(p[1:])
					}
				}
			case strings.HasPrefix(line, "1 "), strings.HasPrefix(line, "2 "),
				strings.HasPrefix(line, "u "), strings.HasPrefix(line, "? "):
				dirty++
			}
		}
	}
	if branch == "" {
		branch = gitCurrentBranch(dir)
	}
	if wtOut, err := debate.GitRun(dir, nil, "worktree", "list", "--porcelain"); err == nil {
		for _, line := range strings.Split(wtOut, "\n") {
			if strings.HasPrefix(line, "worktree ") {
				worktrees++
			}
		}
		if worktrees > 0 {
			worktrees-- // exclude primary checkout so count reflects extra worktrees
		}
	}
	return branch, dirty, ahead, behind, worktrees, isGit, repoRoot
}

func inspectCodingProject(dir string, pinned bool) CodingProject {
	name := filepath.Base(dir)
	branch, dirty, ahead, behind, wts, isGit, repoRoot := gitQuickSummary(dir)
	return CodingProject{
		Path:      dir,
		Name:      name,
		Pinned:    pinned,
		IsGit:     isGit,
		RepoRoot:  repoRoot,
		Branch:    branch,
		Dirty:     dirty,
		Ahead:     ahead,
		Behind:    behind,
		Worktrees: wts,
	}
}

// CodingProjects returns pinned projects, repos under allowed roots, and
// directories referenced by existing coding threads.
func (a *App) CodingProjects() []CodingProject {
	pinned := loadPinnedCodingProjects()
	pinnedSet := map[string]bool{}
	for _, p := range pinned {
		pinnedSet[p] = true
	}

	seen := map[string]bool{}
	order := []string{}
	add := func(p string) {
		n := normalizeDirPath(p)
		if n == "" || seen[n] {
			return
		}
		if st, err := os.Stat(n); err != nil || !st.IsDir() {
			return
		}
		seen[n] = true
		order = append(order, n)
	}

	for _, p := range pinned {
		add(p)
	}

	// Include repositories referenced by existing runs (grouping worktrees under
	// their main repository root).
	for _, r := range a.CLIRuns() {
		if r.RepoRoot != "" {
			add(r.RepoRoot)
		} else if r.Cwd != "" {
			if _, mainRoot, isWT := gitRepoRoots(r.Cwd); isWT && mainRoot != "" {
				add(mainRoot)
			} else if !isManagedCodingWorktree(normalizeDirPath(r.Cwd)) {
				add(r.Cwd)
			}
		}
	}

	// Discover Git repos under external_agents.roots (excluding workspace root
	// unless it is itself a git repo or pinned).
	a.mu.Lock()
	var roots []string
	if a.settings != nil {
		roots = append([]string(nil), a.settings.ExternalAgents.Roots...)
	}
	a.mu.Unlock()
	if len(roots) > 0 {
		allowed := []string{}
		for _, r := range roots {
			if n := normalizeDirPath(r); n != "" {
				allowed = append(allowed, n)
			}
		}
		repos := cwdRepos(allowed)
		repoPaths := make([]string, 0, len(repos))
		for _, p := range repos {
			repoPaths = append(repoPaths, p)
		}
		sort.Strings(repoPaths)
		for _, p := range repoPaths {
			add(p)
		}
	}

	// Inspect in parallel (bounded) so sidebar loads fast even with 20+ repos.
	out := make([]CodingProject, len(order))
	sem := make(chan struct{}, 6)
	var wg sync.WaitGroup
	for i, dir := range order {
		wg.Add(1)
		go func(idx int, d string) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			out[idx] = inspectCodingProject(d, pinnedSet[d])
		}(i, dir)
	}
	wg.Wait()

	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Pinned != out[j].Pinned {
			return out[i].Pinned
		}
		return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name)
	})
	return out
}

// PinCodingProject adds a directory to the Coding sidebar's pinned projects.
func (a *App) PinCodingProject(dir string) (CodingProject, error) {
	n := normalizeDirPath(dir)
	if n == "" {
		return CodingProject{}, errors.New("directory is empty")
	}
	st, err := os.Stat(n)
	if err != nil || !st.IsDir() {
		return CodingProject{}, fmt.Errorf("%s is not a directory", dir)
	}
	// If the chosen folder is inside a git repo, prefer the repo root unless
	// the user specifically chose a subfolder? Keep exact folder if not git, or
	// main repo root if it's a worktree.
	if _, mainRoot, isWT := gitRepoRoots(n); isWT && mainRoot != "" {
		n = mainRoot
	}
	cur := loadPinnedCodingProjects()
	found := false
	for _, p := range cur {
		if p == n {
			found = true
			break
		}
	}
	if !found {
		cur = append(cur, n)
		if err := savePinnedCodingProjects(cur); err != nil {
			return CodingProject{}, err
		}
	}
	return inspectCodingProject(n, true), nil
}

// UnpinCodingProject removes a directory from pinned projects.
func (a *App) UnpinCodingProject(dir string) error {
	n := normalizeDirPath(dir)
	cur := loadPinnedCodingProjects()
	next := make([]string, 0, len(cur))
	for _, p := range cur {
		if p != n {
			next = append(next, p)
		}
	}
	return savePinnedCodingProjects(next)
}

// CodingGitStatus returns branch, ahead/behind, changed files with line stats,
// worktree info, and (cached) GitHub PR metadata for cwd.
func (a *App) CodingGitStatus(cwd string, _ string) (CodingGitSnapshot, error) {
	dir, err := a.codingDir(cwd)
	if err != nil {
		return CodingGitSnapshot{}, err
	}
	snap := CodingGitSnapshot{
		Cwd:   dir,
		Files: []CodingGitFile{},
	}
	repoRoot, mainRoot, isWT := gitRepoRoots(dir)
	if repoRoot == "" {
		return snap, nil
	}
	snap.IsGit = true
	snap.RepoRoot = repoRoot
	snap.MainRepoRoot = mainRoot
	snap.IsWorktree = isWT
	_, ghErr := exec.LookPath("gh")
	snap.HasGH = ghErr == nil

	if subj, err := debate.GitRun(dir, nil, "log", "-1", "--format=%h%x00%s"); err == nil {
		if h, s, ok := strings.Cut(strings.TrimSpace(subj), "\x00"); ok {
			snap.Head = h
			snap.HeadSubject = s
		}
	}

	porcelain, err := debate.GitRun(dir, nil, "status", "--porcelain=v2", "--branch", "-uall")
	if err != nil {
		return snap, err
	}

	filesByPath := map[string]*CodingGitFile{}
	fileOrder := []string{}
	ensureFile := func(p string) *CodingGitFile {
		if f, ok := filesByPath[p]; ok {
			return f
		}
		f := &CodingGitFile{Path: p}
		filesByPath[p] = f
		fileOrder = append(fileOrder, p)
		return f
	}

	for _, line := range strings.Split(porcelain, "\n") {
		switch {
		case strings.HasPrefix(line, "# branch.head "):
			b := strings.TrimSpace(strings.TrimPrefix(line, "# branch.head "))
			if b != "(detached)" {
				snap.Branch = b
			}
		case strings.HasPrefix(line, "# branch.upstream "):
			snap.Upstream = strings.TrimSpace(strings.TrimPrefix(line, "# branch.upstream "))
		case strings.HasPrefix(line, "# branch.ab "):
			for _, tok := range strings.Fields(strings.TrimPrefix(line, "# branch.ab ")) {
				if strings.HasPrefix(tok, "+") {
					snap.Ahead, _ = strconv.Atoi(tok[1:])
				} else if strings.HasPrefix(tok, "-") {
					snap.Behind, _ = strconv.Atoi(tok[1:])
				}
			}
		case strings.HasPrefix(line, "1 "):
			// 1 XY sub mH mI mW hH hI path
			fields := strings.SplitN(line, " ", 9)
			if len(fields) == 9 {
				xy := fields[1]
				p := fields[8]
				f := ensureFile(p)
				f.Staged = len(xy) > 0 && xy[0] != '.'
				f.Unstaged = len(xy) > 1 && xy[1] != '.'
				f.Status = primaryGitStatus(xy)
			}
		case strings.HasPrefix(line, "2 "):
			// 2 XY sub mH mI mW hH hI Xscore path\torigPath
			fields := strings.SplitN(line, " ", 10)
			if len(fields) == 10 {
				xy := fields[1]
				p, orig, _ := strings.Cut(fields[9], "\t")
				f := ensureFile(p)
				f.OldPath = orig
				f.Staged = len(xy) > 0 && xy[0] != '.'
				f.Unstaged = len(xy) > 1 && xy[1] != '.'
				f.Status = primaryGitStatus(xy)
			}
		case strings.HasPrefix(line, "u "):
			fields := strings.SplitN(line, " ", 11)
			if len(fields) == 11 {
				f := ensureFile(fields[10])
				f.Unstaged = true
				f.Status = "U"
			}
		case strings.HasPrefix(line, "? "):
			p := strings.TrimPrefix(line, "? ")
			if p != "" {
				f := ensureFile(p)
				f.Untracked = true
				f.Unstaged = true
				f.Status = "?"
			}
		}
	}
	if snap.Branch == "" {
		snap.Branch = gitCurrentBranch(dir)
	}

	// Fill per-file +/- stats.
	applyNumstat := func(out string) {
		for _, line := range strings.Split(out, "\n") {
			parts := strings.Split(line, "\t")
			if len(parts) < 3 {
				continue
			}
			p := parts[2]
			if len(parts) >= 4 && parts[3] != "" {
				p = parts[3]
			}
			f, ok := filesByPath[p]
			if !ok {
				continue
			}
			if parts[0] == "-" || parts[1] == "-" {
				f.Binary = true
				continue
			}
			add, _ := strconv.Atoi(parts[0])
			del, _ := strconv.Atoi(parts[1])
			f.Add += add
			f.Del += del
		}
	}
	if snap.Head != "" {
		if num, err := debate.GitRun(dir, nil, "diff", "--numstat", "--no-renames", "HEAD"); err == nil {
			applyNumstat(num)
		}
	} else {
		if num, err := debate.GitRun(dir, nil, "diff", "--cached", "--numstat"); err == nil {
			applyNumstat(num)
		}
		if num, err := debate.GitRun(dir, nil, "diff", "--numstat"); err == nil {
			applyNumstat(num)
		}
	}

	// Count lines for untracked text files (capped cleanly so giant files don't stall).
	for _, p := range fileOrder {
		f := filesByPath[p]
		if f.Untracked {
			full := filepath.Join(repoRoot, filepath.FromSlash(p))
			if st, err := os.Stat(full); err == nil && !st.IsDir() {
				if st.Size() > 1<<20 {
					f.Binary = true
				} else if data, err := os.ReadFile(full); err == nil {
					if isBinaryBytes(data) {
						f.Binary = true
					} else if len(data) > 0 {
						f.Add = bytes.Count(data, []byte{'\n'})
						if data[len(data)-1] != '\n' {
							f.Add++
						}
					}
				}
			}
		}
		snap.TotalAdd += f.Add
		snap.TotalDel += f.Del
		snap.Files = append(snap.Files, *f)
	}

	if snap.HasGH && snap.Branch != "" && snap.Upstream != "" {
		snap.PR = cachedGHPR(dir, snap.Branch)
	}
	return snap, nil
}

func primaryGitStatus(xy string) string {
	for _, c := range xy {
		if c != '.' && c != ' ' {
			return string(c)
		}
	}
	return "M"
}

func isBinaryBytes(data []byte) bool {
	n := len(data)
	if n > 8000 {
		n = 8000
	}
	if bytes.IndexByte(data[:n], 0) >= 0 {
		return true
	}
	return !utf8.Valid(data[:n])
}

func cachedGHPR(dir, branch string) *CodingGitPR {
	key := dir + "\x00" + branch
	codingPRMu.Lock()
	if ent, ok := codingPRCache[key]; ok && time.Since(ent.at) < codingPRCacheTTL {
		codingPRMu.Unlock()
		return ent.pr
	}
	codingPRMu.Unlock()

	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "gh", "pr", "view", "--json", "number,title,url,state,isDraft")
	cmd.Dir = dir
	out, err := cmd.Output()
	var pr *CodingGitPR
	if err == nil {
		var raw struct {
			Number  int    `json:"number"`
			Title   string `json:"title"`
			URL     string `json:"url"`
			State   string `json:"state"`
			IsDraft bool   `json:"isDraft"`
		}
		if json.Unmarshal(out, &raw) == nil && raw.Number > 0 {
			pr = &CodingGitPR{
				Number: raw.Number,
				Title:  raw.Title,
				URL:    raw.URL,
				State:  raw.State,
				Draft:  raw.IsDraft,
			}
		}
	}
	codingPRMu.Lock()
	codingPRCache[key] = codingPRCacheEntry{at: time.Now(), pr: pr}
	codingPRMu.Unlock()
	return pr
}

func invalidateGHPRCache(dir string) {
	codingPRMu.Lock()
	defer codingPRMu.Unlock()
	for k := range codingPRCache {
		if strings.HasPrefix(k, dir+"\x00") {
			delete(codingPRCache, k)
		}
	}
}

func sanitizeRepoRelPath(rel string) (string, error) {
	rel = strings.TrimSpace(rel)
	if rel == "" {
		return "", nil
	}
	if strings.ContainsRune(rel, 0) || filepath.IsAbs(rel) {
		return "", errors.New("invalid relative file path")
	}
	clean := filepath.Clean(filepath.FromSlash(rel))
	if clean == "." || clean == ".." || strings.HasPrefix(clean, ".."+string(filepath.Separator)) {
		return "", errors.New("path escapes repository")
	}
	return filepath.ToSlash(clean), nil
}

func syntheticUntrackedDiff(repoRoot, rel string) (string, int) {
	full := filepath.Join(repoRoot, filepath.FromSlash(rel))
	st, err := os.Stat(full)
	if err != nil || st.IsDir() {
		return "", 0
	}
	if st.Size() > 256<<10 {
		return fmt.Sprintf("diff --git a/%s b/%s\nnew file mode 100644\nBinary or large untracked file (%d bytes)\n", rel, rel, st.Size()), 0
	}
	data, err := os.ReadFile(full)
	if err != nil {
		return "", 0
	}
	if isBinaryBytes(data) {
		return fmt.Sprintf("diff --git a/%s b/%s\nnew file mode 100644\nBinary files /dev/null and b/%s differ\n", rel, rel, rel), 0
	}
	var b strings.Builder
	fmt.Fprintf(&b, "diff --git a/%s b/%s\nnew file mode 100644\n--- /dev/null\n+++ b/%s\n", rel, rel, rel)
	if len(data) == 0 {
		return b.String(), 0
	}
	text := strings.TrimSuffix(string(data), "\n")
	lines := strings.Split(text, "\n")
	fmt.Fprintf(&b, "@@ -0,0 +1,%d @@\n", len(lines))
	for _, line := range lines {
		b.WriteByte('+')
		b.WriteString(line)
		b.WriteByte('\n')
	}
	return b.String(), len(lines)
}

// CodingGitDiff returns a unified diff for cwd.
// scope: "working" (default, HEAD + untracked), "staged", "unstaged", or "thread" (from baseRef).
func (a *App) CodingGitDiff(cwd, relPath, scope, baseRef string) (CodingGitDiffResult, error) {
	dir, err := a.codingDir(cwd)
	if err != nil {
		return CodingGitDiffResult{}, err
	}
	repoRoot, _, _ := gitRepoRoots(dir)
	if repoRoot == "" {
		return CodingGitDiffResult{}, errors.New("not a git repository")
	}
	cleanPath, err := sanitizeRepoRelPath(relPath)
	if err != nil {
		return CodingGitDiffResult{}, err
	}
	scope = strings.TrimSpace(strings.ToLower(scope))
	if scope == "" {
		scope = "working"
	}

	var diffBuf strings.Builder
	var files, add, del int

	switch scope {
	case "thread":
		base := strings.TrimSpace(baseRef)
		if base == "" {
			base = debate.GitHead(repoRoot)
		}
		if base == "" {
			return CodingGitDiffResult{}, errors.New("no base commit recorded for this thread")
		}
		headSnap, err := debate.GitSnapshot(repoRoot)
		if err != nil {
			return CodingGitDiffResult{}, err
		}
		args := []string{"diff", "--no-color", "--no-ext-diff", base, headSnap}
		numArgs := []string{"diff", "--numstat", "--no-color", "--no-ext-diff", base, headSnap}
		if cleanPath != "" {
			args = append(args, "--", cleanPath)
			numArgs = append(numArgs, "--", cleanPath)
		}
		if num, err := debate.GitRun(repoRoot, nil, numArgs...); err == nil {
			st := debate.ParseNumstat(num)
			files, add, del = st.Files, st.Add, st.Del
		}
		text, err := debate.GitRun(repoRoot, nil, args...)
		if err != nil {
			return CodingGitDiffResult{}, err
		}
		diffBuf.WriteString(text)

	case "staged":
		args := []string{"diff", "--cached", "--no-color", "--no-ext-diff"}
		numArgs := []string{"diff", "--cached", "--numstat", "--no-color", "--no-ext-diff"}
		if cleanPath != "" {
			args = append(args, "--", cleanPath)
			numArgs = append(numArgs, "--", cleanPath)
		}
		if num, err := debate.GitRun(repoRoot, nil, numArgs...); err == nil {
			st := debate.ParseNumstat(num)
			files, add, del = st.Files, st.Add, st.Del
		}
		text, err := debate.GitRun(repoRoot, nil, args...)
		if err != nil {
			return CodingGitDiffResult{}, err
		}
		diffBuf.WriteString(text)

	case "unstaged":
		args := []string{"diff", "--no-color", "--no-ext-diff"}
		numArgs := []string{"diff", "--numstat", "--no-color", "--no-ext-diff"}
		if cleanPath != "" {
			args = append(args, "--", cleanPath)
			numArgs = append(numArgs, "--", cleanPath)
		}
		if num, err := debate.GitRun(repoRoot, nil, numArgs...); err == nil {
			st := debate.ParseNumstat(num)
			files, add, del = st.Files, st.Add, st.Del
		}
		text, err := debate.GitRun(repoRoot, nil, args...)
		if err != nil {
			return CodingGitDiffResult{}, err
		}
		diffBuf.WriteString(text)

	default: // "working": HEAD diff + untracked files
		hasHead := debate.GitHead(repoRoot) != ""
		if hasHead {
			args := []string{"diff", "--no-color", "--no-ext-diff", "HEAD"}
			numArgs := []string{"diff", "--numstat", "--no-color", "--no-ext-diff", "HEAD"}
			if cleanPath != "" {
				args = append(args, "--", cleanPath)
				numArgs = append(numArgs, "--", cleanPath)
			}
			if num, err := debate.GitRun(repoRoot, nil, numArgs...); err == nil {
				st := debate.ParseNumstat(num)
				files, add, del = st.Files, st.Add, st.Del
			}
			if text, err := debate.GitRun(repoRoot, nil, args...); err == nil {
				diffBuf.WriteString(text)
			}
		} else {
			args := []string{"diff", "--cached", "--no-color", "--no-ext-diff"}
			if cleanPath != "" {
				args = append(args, "--", cleanPath)
			}
			if text, err := debate.GitRun(repoRoot, nil, args...); err == nil {
				diffBuf.WriteString(text)
			}
		}
		// Append untracked files so newly created files are reviewable inline.
		lsArgs := []string{"ls-files", "--others", "--exclude-standard"}
		if cleanPath != "" {
			lsArgs = append(lsArgs, "--", cleanPath)
		}
		if untracked, err := debate.GitRun(repoRoot, nil, lsArgs...); err == nil {
			for _, p := range strings.Split(strings.TrimSpace(untracked), "\n") {
				p = strings.TrimSpace(p)
				if p == "" {
					continue
				}
				if diffBuf.Len() >= codingDiffMaxBytes {
					break
				}
				syn, added := syntheticUntrackedDiff(repoRoot, p)
				if syn != "" {
					if diffBuf.Len() > 0 && !strings.HasSuffix(diffBuf.String(), "\n") {
						diffBuf.WriteByte('\n')
					}
					diffBuf.WriteString(syn)
					files++
					add += added
				}
			}
		}
	}

	raw := diffBuf.String()
	truncated := false
	if len(raw) > codingDiffMaxBytes {
		raw = raw[:codingDiffMaxBytes]
		if idx := strings.LastIndexByte(raw, '\n'); idx > 0 {
			raw = raw[:idx+1]
		}
		truncated = true
	}
	return CodingGitDiffResult{
		Diff:      raw,
		Truncated: truncated,
		Files:     files,
		Add:       add,
		Del:       del,
	}, nil
}

// CodingGitStage stages or unstages specific relative paths (or all if empty).
func (a *App) CodingGitStage(cwd string, paths []string, unstage bool) error {
	dir, err := a.codingDir(cwd)
	if err != nil {
		return err
	}
	repoRoot, _, _ := gitRepoRoots(dir)
	if repoRoot == "" {
		return errors.New("not a git repository")
	}
	clean := make([]string, 0, len(paths))
	for _, p := range paths {
		c, err := sanitizeRepoRelPath(p)
		if err != nil {
			return err
		}
		if c != "" {
			clean = append(clean, c)
		}
	}
	if unstage {
		if debate.GitHead(repoRoot) == "" {
			args := []string{"rm", "--cached", "-r", "--"}
			if len(clean) == 0 {
				args = append(args, ".")
			} else {
				args = append(args, clean...)
			}
			_, err = debate.GitRun(repoRoot, nil, args...)
			return err
		}
		args := []string{"reset", "HEAD", "--"}
		if len(clean) > 0 {
			args = append(args, clean...)
		} else {
			args = []string{"reset", "HEAD"}
		}
		_, err = debate.GitRun(repoRoot, nil, args...)
		return err
	}
	if len(clean) == 0 {
		_, err = debate.GitRun(repoRoot, nil, "add", "-A")
		return err
	}
	args := append([]string{"add", "--"}, clean...)
	_, err = debate.GitRun(repoRoot, nil, args...)
	return err
}

// CodingGitRevert discards local changes to one file (or deletes an untracked file).
func (a *App) CodingGitRevert(cwd, relPath string, untracked bool) error {
	dir, err := a.codingDir(cwd)
	if err != nil {
		return err
	}
	repoRoot, _, _ := gitRepoRoots(dir)
	if repoRoot == "" {
		return errors.New("not a git repository")
	}
	clean, err := sanitizeRepoRelPath(relPath)
	if err != nil || clean == "" {
		return errors.New("a file path is required")
	}
	if untracked {
		full := filepath.Join(repoRoot, filepath.FromSlash(clean))
		if !within(repoRoot, full) {
			return errors.New("path escapes repository")
		}
		return os.Remove(full)
	}
	// Restore both index and working tree to HEAD.
	if debate.GitHead(repoRoot) != "" {
		if _, err := debate.GitRun(repoRoot, nil, "checkout", "HEAD", "--", clean); err == nil {
			return nil
		}
	}
	_, err = debate.GitRun(repoRoot, nil, "checkout", "--", clean)
	return err
}

// CodingGitBranches lists local branches sorted by most recent commit date.
func (a *App) CodingGitBranches(cwd string) ([]CodingGitBranch, error) {
	dir, err := a.codingDir(cwd)
	if err != nil {
		return nil, err
	}
	repoRoot, _, _ := gitRepoRoots(dir)
	if repoRoot == "" {
		return []CodingGitBranch{}, nil
	}
	out, err := debate.GitRun(repoRoot, nil, "for-each-ref",
		"--sort=-committerdate",
		"--format=%(HEAD)%09%(refname:short)%09%(upstream:short)%09%(worktreepath)%09%(committerdate:relative)",
		"refs/heads")
	if err != nil {
		return nil, err
	}
	branches := []CodingGitBranch{}
	for _, line := range strings.Split(strings.TrimSpace(out), "\n") {
		if line == "" {
			continue
		}
		parts := strings.Split(line, "\t")
		if len(parts) < 2 {
			continue
		}
		b := CodingGitBranch{
			Current: parts[0] == "*",
			Name:    parts[1],
		}
		if len(parts) > 2 {
			b.Upstream = parts[2]
		}
		if len(parts) > 3 {
			b.Worktree = parts[3]
		}
		if len(parts) > 4 {
			b.UpdatedAt = parts[4]
		}
		branches = append(branches, b)
	}
	return branches, nil
}

// CodingGitCheckout switches to an existing branch or creates a new one.
func (a *App) CodingGitCheckout(cwd, branch string, create bool, base string) error {
	dir, err := a.codingDir(cwd)
	if err != nil {
		return err
	}
	repoRoot, _, _ := gitRepoRoots(dir)
	if repoRoot == "" {
		return errors.New("not a git repository")
	}
	branch = strings.TrimSpace(branch)
	if branch == "" || strings.HasPrefix(branch, "-") {
		return errors.New("invalid branch name")
	}
	var args []string
	if create {
		args = []string{"checkout", "-b", branch}
		if base = strings.TrimSpace(base); base != "" && !strings.HasPrefix(base, "-") {
			args = append(args, base)
		}
	} else {
		args = []string{"checkout", branch}
	}
	if _, err := debate.GitRun(repoRoot, nil, args...); err != nil {
		return err
	}
	invalidateGHPRCache(repoRoot)
	return nil
}

// CodingGitDraftCommit crafts a fast, deterministic one-line commit message
// from the current changed files so developers can commit in one click.
func (a *App) CodingGitDraftCommit(cwd string) (string, error) {
	snap, err := a.CodingGitStatus(cwd, "")
	if err != nil {
		return "", err
	}
	if !snap.IsGit {
		return "", errors.New("not a git repository")
	}
	if len(snap.Files) == 0 {
		return "", errors.New("nothing to commit")
	}
	// Prefer staged files if any are staged, otherwise consider all changed files.
	files := make([]CodingGitFile, 0, len(snap.Files))
	for _, f := range snap.Files {
		if f.Staged {
			files = append(files, f)
		}
	}
	if len(files) == 0 {
		files = snap.Files
	}

	verb := "Update"
	allAdded := true
	allDeleted := true
	for _, f := range files {
		if f.Status != "A" && f.Status != "?" {
			allAdded = false
		}
		if f.Status != "D" {
			allDeleted = false
		}
	}
	switch {
	case allAdded:
		verb = "Add"
	case allDeleted:
		verb = "Remove"
	}

	if len(files) == 1 {
		return fmt.Sprintf("%s %s", verb, filepath.Base(files[0].Path)), nil
	}
	// Find common top-level directory or area.
	areas := map[string]int{}
	for _, f := range files {
		parts := strings.Split(filepath.ToSlash(f.Path), "/")
		area := parts[0]
		if len(parts) > 2 && (area == "internal" || area == "src" || area == "pkg" || area == "frontend" || area == "cmd") {
			area = parts[1]
		}
		areas[area]++
	}
	topArea, topCount := "", 0
	for k, v := range areas {
		if v > topCount || (v == topCount && k < topArea) {
			topArea, topCount = k, v
		}
	}
	if len(areas) == 1 && topArea != "" {
		return fmt.Sprintf("%s %s (%d files)", verb, topArea, len(files)), nil
	}
	if topArea != "" && topCount*2 >= len(files) {
		return fmt.Sprintf("%s %s and %d other files", verb, topArea, len(files)-topCount), nil
	}
	return fmt.Sprintf("%s %d files", verb, len(files)), nil
}

// CodingGitCommit commits staged (or all) changes and optionally pushes.
func (a *App) CodingGitCommit(cwd, message string, stageAll bool, push bool) (CodingGitCommitResult, error) {
	dir, err := a.codingDir(cwd)
	if err != nil {
		return CodingGitCommitResult{}, err
	}
	repoRoot, _, _ := gitRepoRoots(dir)
	if repoRoot == "" {
		return CodingGitCommitResult{}, errors.New("not a git repository")
	}
	msg := strings.TrimSpace(message)
	if msg == "" {
		return CodingGitCommitResult{}, errors.New("commit message is empty")
	}
	if stageAll {
		if _, err := debate.GitRun(repoRoot, nil, "add", "-A"); err != nil {
			return CodingGitCommitResult{}, err
		}
	}
	out, err := debate.GitRun(repoRoot, nil, "commit", "-m", msg)
	if err != nil {
		return CodingGitCommitResult{}, err
	}
	sha := ""
	if h, herr := debate.GitRun(repoRoot, nil, "rev-parse", "--short", "HEAD"); herr == nil {
		sha = strings.TrimSpace(h)
	}
	subject := strings.SplitN(msg, "\n", 2)[0]
	res := CodingGitCommitResult{
		SHA:     sha,
		Subject: subject,
		Output:  strings.TrimSpace(out),
	}
	if push {
		pushOut, perr := a.CodingGitPush(repoRoot)
		if perr != nil {
			return res, fmt.Errorf("committed %s, but push failed: %w", sha, perr)
		}
		res.Pushed = true
		if pushOut != "" {
			res.Output = strings.TrimSpace(res.Output + "\n" + pushOut)
		}
	}
	invalidateGHPRCache(repoRoot)
	return res, nil
}

// CodingGitPush pushes the current branch to origin (setting upstream if needed).
func (a *App) CodingGitPush(cwd string) (string, error) {
	dir, err := a.codingDir(cwd)
	if err != nil {
		return "", err
	}
	repoRoot, _, _ := gitRepoRoots(dir)
	if repoRoot == "" {
		return "", errors.New("not a git repository")
	}
	branch := gitCurrentBranch(repoRoot)
	if branch == "" {
		return "", errors.New("cannot push detached HEAD")
	}
	out, err := debate.GitRun(repoRoot, nil, "push", "-u", "origin", branch)
	if err != nil {
		return "", err
	}
	invalidateGHPRCache(repoRoot)
	return strings.TrimSpace(out), nil
}

// CodingGitCreatePR pushes the current branch and opens a GitHub pull request via `gh`.
func (a *App) CodingGitCreatePR(cwd, title, body, base string, draft bool) (CodingGitPR, error) {
	dir, err := a.codingDir(cwd)
	if err != nil {
		return CodingGitPR{}, err
	}
	repoRoot, _, _ := gitRepoRoots(dir)
	if repoRoot == "" {
		return CodingGitPR{}, errors.New("not a git repository")
	}
	if _, err := exec.LookPath("gh"); err != nil {
		return CodingGitPR{}, errors.New("GitHub CLI (gh) is not installed")
	}
	if _, err := a.CodingGitPush(repoRoot); err != nil {
		return CodingGitPR{}, err
	}
	title = strings.TrimSpace(title)
	if title == "" {
		if s, err := debate.GitRun(repoRoot, nil, "log", "-1", "--format=%s"); err == nil {
			title = strings.TrimSpace(s)
		}
	}
	if title == "" {
		title = gitCurrentBranch(repoRoot)
	}
	args := []string{"pr", "create", "--title", title, "--body", strings.TrimSpace(body)}
	if base = strings.TrimSpace(base); base != "" && !strings.HasPrefix(base, "-") {
		args = append(args, "--base", base)
	}
	if draft {
		args = append(args, "--draft")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "gh", args...)
	cmd.Dir = repoRoot
	var out, errb bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &errb
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(errb.String())
		if msg == "" {
			msg = err.Error()
		}
		return CodingGitPR{}, fmt.Errorf("gh pr create: %s", msg)
	}
	invalidateGHPRCache(repoRoot)
	branch := gitCurrentBranch(repoRoot)
	if pr := cachedGHPR(repoRoot, branch); pr != nil {
		return *pr, nil
	}
	url := strings.TrimSpace(out.String())
	return CodingGitPR{Title: title, URL: url, State: "OPEN", Draft: draft}, nil
}

var branchSlugRe = regexp.MustCompile(`[^a-z0-9]+`)

func slugifyBranch(prompt string) string {
	s := strings.ToLower(strings.TrimSpace(prompt))
	s = branchSlugRe.ReplaceAllString(s, "-")
	s = strings.Trim(s, "-")
	if len(s) > 28 {
		s = strings.TrimRight(s[:28], "-")
	}
	if s == "" {
		s = "task"
	}
	var rnd [2]byte
	_, _ = rand.Read(rnd[:])
	return "sl/" + s + "-" + hex.EncodeToString(rnd[:])
}

// CodingWorktreeCreate creates an isolated Git worktree and branch under
// <data>/worktrees/<repo>/<slug>.
func (a *App) CodingWorktreeCreate(repoDir, branchName, baseBranch string) (CodingWorktreeInfo, error) {
	dir, err := a.codingDir(repoDir)
	if err != nil {
		return CodingWorktreeInfo{}, err
	}
	_, mainRoot, _ := gitRepoRoots(dir)
	if mainRoot == "" {
		return CodingWorktreeInfo{}, errors.New("worktrees require a git repository")
	}
	if debate.GitHead(mainRoot) == "" {
		return CodingWorktreeInfo{}, errors.New("repository has no commits yet")
	}
	branch := strings.TrimSpace(branchName)
	if branch == "" {
		branch = slugifyBranch("work")
	}
	if strings.HasPrefix(branch, "-") || strings.Contains(branch, "..") || strings.ContainsAny(branch, " \t\n~^:?*[\\") {
		return CodingWorktreeInfo{}, fmt.Errorf("invalid branch name %q", branch)
	}
	base := strings.TrimSpace(baseBranch)
	if base == "" {
		base = gitCurrentBranch(mainRoot)
	}
	if base == "" {
		base = "HEAD"
	}

	repoName := filepath.Base(mainRoot)
	dirSlug := strings.ReplaceAll(branch, "/", "-")
	parent := filepath.Join(codingWorktreesDir(), repoName)
	if err := os.MkdirAll(parent, 0o755); err != nil {
		return CodingWorktreeInfo{}, err
	}
	wtPath := filepath.Join(parent, dirSlug)
	if _, err := os.Stat(wtPath); err == nil {
		var rnd [2]byte
		_, _ = rand.Read(rnd[:])
		wtPath = wtPath + "-" + hex.EncodeToString(rnd[:])
	}

	// Check if branch already exists; if so attach it, else create from base.
	_, branchExistsErr := debate.GitRun(mainRoot, nil, "show-ref", "--verify", "--quiet", "refs/heads/"+branch)
	if branchExistsErr == nil {
		if _, err := debate.GitRun(mainRoot, nil, "worktree", "add", wtPath, branch); err != nil {
			return CodingWorktreeInfo{}, err
		}
	} else {
		if _, err := debate.GitRun(mainRoot, nil, "worktree", "add", "-b", branch, wtPath, base); err != nil {
			return CodingWorktreeInfo{}, err
		}
	}
	wtPath = normalizeDirPath(wtPath)
	return CodingWorktreeInfo{
		Path:       wtPath,
		RepoRoot:   mainRoot,
		Branch:     branch,
		BaseBranch: base,
		Head:       debate.GitHead(wtPath),
		Managed:    true,
	}, nil
}

// CodingWorktreeList lists all Git worktrees belonging to repoDir's repository.
func (a *App) CodingWorktreeList(repoDir string) ([]CodingWorktreeInfo, error) {
	dir, err := a.codingDir(repoDir)
	if err != nil {
		return nil, err
	}
	_, mainRoot, _ := gitRepoRoots(dir)
	if mainRoot == "" {
		return []CodingWorktreeInfo{}, nil
	}
	out, err := debate.GitRun(mainRoot, nil, "worktree", "list", "--porcelain")
	if err != nil {
		return nil, err
	}
	var list []CodingWorktreeInfo
	var cur *CodingWorktreeInfo
	flush := func() {
		if cur != nil && cur.Path != "" {
			cur.Path = normalizeDirPath(cur.Path)
			cur.RepoRoot = mainRoot
			cur.IsMain = cur.Path == mainRoot
			cur.Managed = isManagedCodingWorktree(cur.Path)
			list = append(list, *cur)
		}
		cur = nil
	}
	for _, line := range strings.Split(out, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			flush()
			continue
		}
		switch {
		case strings.HasPrefix(line, "worktree "):
			flush()
			cur = &CodingWorktreeInfo{Path: strings.TrimPrefix(line, "worktree ")}
		case cur != nil && strings.HasPrefix(line, "HEAD "):
			cur.Head = strings.TrimPrefix(line, "HEAD ")
		case cur != nil && strings.HasPrefix(line, "branch "):
			ref := strings.TrimPrefix(line, "branch ")
			cur.Branch = strings.TrimPrefix(ref, "refs/heads/")
		}
	}
	flush()
	return list, nil
}

// CodingWorktreeMerge merges a worktree branch back into targetBranch (default
// the main checkout's current branch) and optionally removes the worktree.
func (a *App) CodingWorktreeMerge(worktreePath, targetBranch string, removeAfter bool) (string, error) {
	dir, err := a.codingDir(worktreePath)
	if err != nil {
		return "", err
	}
	repoRoot, mainRoot, isWT := gitRepoRoots(dir)
	if !isWT || mainRoot == "" || repoRoot == mainRoot {
		return "", errors.New("that directory is not a linked git worktree")
	}
	wtBranch := gitCurrentBranch(repoRoot)
	if wtBranch == "" {
		return "", errors.New("worktree is on a detached HEAD")
	}
	// Refuse merging with uncommitted worktree changes so nothing is silently lost.
	if st, err := debate.GitRun(repoRoot, nil, "status", "--porcelain"); err == nil && strings.TrimSpace(st) != "" {
		return "", errors.New("worktree has uncommitted changes; commit or discard them before merging")
	}
	if targetBranch = strings.TrimSpace(targetBranch); targetBranch != "" {
		curMain := gitCurrentBranch(mainRoot)
		if curMain != targetBranch {
			if _, err := debate.GitRun(mainRoot, nil, "checkout", targetBranch); err != nil {
				return "", fmt.Errorf("switch main repo to %s: %w", targetBranch, err)
			}
		}
	}
	out, err := debate.GitRun(mainRoot, nil, "merge", "--no-edit", wtBranch)
	if err != nil {
		_, _ = debate.GitRun(mainRoot, nil, "merge", "--abort")
		return "", fmt.Errorf("merge %s conflicted and was aborted: %w", wtBranch, err)
	}
	if removeAfter {
		_ = a.CodingWorktreeRemove(repoRoot, true)
	}
	return strings.TrimSpace(out), nil
}

// CodingWorktreeRemove removes a linked Git worktree (and optionally deletes its branch).
func (a *App) CodingWorktreeRemove(worktreePath string, deleteBranch bool) error {
	dir, err := a.codingDir(worktreePath)
	if err != nil {
		return err
	}
	repoRoot, mainRoot, isWT := gitRepoRoots(dir)
	if !isWT || mainRoot == "" || repoRoot == mainRoot {
		return errors.New("cannot remove the main repository checkout")
	}
	wtBranch := gitCurrentBranch(repoRoot)
	if _, err := debate.GitRun(mainRoot, nil, "worktree", "remove", "--force", repoRoot); err != nil {
		return err
	}
	_, _ = debate.GitRun(mainRoot, nil, "worktree", "prune")
	if deleteBranch && wtBranch != "" && wtBranch != gitCurrentBranch(mainRoot) {
		_, _ = debate.GitRun(mainRoot, nil, "branch", "-D", wtBranch)
	}
	return nil
}

// CodingListFiles returns up to 40 repository-relative file paths matching
// query for @file mentions in the composer.
func (a *App) CodingListFiles(cwd, query string) ([]string, error) {
	dir, err := a.codingDir(cwd)
	if err != nil {
		return nil, err
	}
	var all []string
	if repoRoot, _, _ := gitRepoRoots(dir); repoRoot != "" {
		if out, err := debate.GitRun(repoRoot, nil, "ls-files", "--cached", "--others", "--exclude-standard"); err == nil {
			for _, line := range strings.Split(out, "\n") {
				if line = strings.TrimSpace(line); line != "" {
					all = append(all, line)
				}
			}
		}
	}
	if len(all) == 0 {
		// Fallback shallow walk for non-git workspaces.
		_ = filepath.WalkDir(dir, func(p string, d os.DirEntry, err error) error {
			if err != nil || len(all) > 4000 {
				return filepath.SkipDir
			}
			if d.IsDir() {
				name := d.Name()
				if name == ".git" || name == "node_modules" || name == "vendor" || name == "dist" || name == "build" || name == ".next" {
					return filepath.SkipDir
				}
				return nil
			}
			if rel, rerr := filepath.Rel(dir, p); rerr == nil {
				all = append(all, filepath.ToSlash(rel))
			}
			return nil
		})
	}

	q := strings.ToLower(strings.TrimSpace(query))
	const limit = 40
	if q == "" {
		if len(all) > limit {
			return all[:limit], nil
		}
		return all, nil
	}

	type scored struct {
		path  string
		score int
	}
	var hits []scored
	for _, f := range all {
		lf := strings.ToLower(f)
		base := strings.ToLower(filepath.Base(f))
		s := 0
		switch {
		case base == q:
			s = 100
		case strings.HasPrefix(base, q):
			s = 80
		case strings.Contains(base, q):
			s = 60
		case strings.Contains(lf, q):
			s = 40
		case fuzzySubseq(q, lf):
			s = 20
		}
		if s > 0 {
			hits = append(hits, scored{path: f, score: s})
		}
	}
	sort.Slice(hits, func(i, j int) bool {
		if hits[i].score != hits[j].score {
			return hits[i].score > hits[j].score
		}
		if len(hits[i].path) != len(hits[j].path) {
			return len(hits[i].path) < len(hits[j].path)
		}
		return hits[i].path < hits[j].path
	})
	if len(hits) > limit {
		hits = hits[:limit]
	}
	out := make([]string, len(hits))
	for i, h := range hits {
		out[i] = h.path
	}
	return out, nil
}

func fuzzySubseq(needle, hay string) bool {
	ni := 0
	for hi := 0; hi < len(hay) && ni < len(needle); hi++ {
		if hay[hi] == needle[ni] {
			ni++
		}
	}
	return ni == len(needle)
}

func appBundleInstalled(name string) bool {
	if runtime.GOOS != "darwin" {
		return false
	}
	for _, base := range []string{"/Applications", filepath.Join(cliExpandHome("~"), "Applications")} {
		if _, err := os.Stat(filepath.Join(base, name+".app")); err == nil {
			return true
		}
	}
	return false
}

// CodingOpenTargets lists installed editors, terminals, and Finder on this machine.
func (a *App) CodingOpenTargets() []CodingOpenTarget {
	out := []CodingOpenTarget{}
	hasCLI := func(bin string) bool {
		_, err := exec.LookPath(bin)
		return err == nil
	}
	if hasCLI("cursor") || appBundleInstalled("Cursor") {
		out = append(out, CodingOpenTarget{ID: "cursor", Label: "Cursor", Kind: "editor"})
	}
	if hasCLI("code") || appBundleInstalled("Visual Studio Code") {
		out = append(out, CodingOpenTarget{ID: "code", Label: "VS Code", Kind: "editor"})
	}
	if appBundleInstalled("Antigravity IDE") || appBundleInstalled("Antigravity") {
		out = append(out, CodingOpenTarget{ID: "antigravity", Label: "Antigravity IDE", Kind: "editor"})
	}
	if hasCLI("zed") || appBundleInstalled("Zed") {
		out = append(out, CodingOpenTarget{ID: "zed", Label: "Zed", Kind: "editor"})
	}
	if appBundleInstalled("Xcode") {
		out = append(out, CodingOpenTarget{ID: "xcode", Label: "Xcode", Kind: "editor"})
	}
	if appBundleInstalled("Ghostty") {
		out = append(out, CodingOpenTarget{ID: "ghostty", Label: "Ghostty", Kind: "terminal"})
	}
	if appBundleInstalled("iTerm") {
		out = append(out, CodingOpenTarget{ID: "iterm", Label: "iTerm", Kind: "terminal"})
	}
	if appBundleInstalled("Warp") {
		out = append(out, CodingOpenTarget{ID: "warp", Label: "Warp", Kind: "terminal"})
	}
	if runtime.GOOS == "darwin" {
		out = append(out, CodingOpenTarget{ID: "terminal", Label: "Terminal", Kind: "terminal"})
		out = append(out, CodingOpenTarget{ID: "finder", Label: "Finder", Kind: "files"})
	}
	return out
}

// CodingOpenIn opens a workspace directory (or file inside it) in an installed
// editor, terminal, or Finder.
func (a *App) CodingOpenIn(path, target string) error {
	dir, err := a.codingDir(path)
	if err != nil {
		// Allow opening a file inside an allowed directory.
		parent := filepath.Dir(cliExpandHome(path))
		if _, perr := a.codingDir(parent); perr != nil {
			return err
		}
		dir = normalizeDirPath(path)
	}
	if runtime.GOOS != "darwin" {
		if bin, err := exec.LookPath(target); err == nil {
			return exec.Command(bin, dir).Start()
		}
		return fmt.Errorf("cannot open %s on %s", target, runtime.GOOS)
	}
	switch strings.ToLower(strings.TrimSpace(target)) {
	case "cursor":
		if bin, err := exec.LookPath("cursor"); err == nil {
			return exec.Command(bin, dir).Start()
		}
		return exec.Command("open", "-a", "Cursor", dir).Start()
	case "code":
		if bin, err := exec.LookPath("code"); err == nil {
			return exec.Command(bin, dir).Start()
		}
		return exec.Command("open", "-a", "Visual Studio Code", dir).Start()
	case "antigravity":
		if appBundleInstalled("Antigravity IDE") {
			return exec.Command("open", "-a", "Antigravity IDE", dir).Start()
		}
		return exec.Command("open", "-a", "Antigravity", dir).Start()
	case "zed":
		if bin, err := exec.LookPath("zed"); err == nil {
			return exec.Command(bin, dir).Start()
		}
		return exec.Command("open", "-a", "Zed", dir).Start()
	case "xcode":
		return exec.Command("open", "-a", "Xcode", dir).Start()
	case "ghostty":
		return exec.Command("open", "-a", "Ghostty", dir).Start()
	case "iterm":
		return exec.Command("open", "-a", "iTerm", dir).Start()
	case "warp":
		return exec.Command("open", "-a", "Warp", dir).Start()
	case "terminal":
		return exec.Command("open", "-a", "Terminal", dir).Start()
	case "finder", "":
		return exec.Command("open", dir).Start()
	default:
		return fmt.Errorf("unknown target %q", target)
	}
}

// CodingListeningPorts returns sorted localhost TCP ports currently listened on
// by processes whose working directory is inside cwd (e.g. dev servers started
// in this worktree). Best-effort: returns an empty slice if lsof is absent.
func (a *App) CodingListeningPorts(cwd string) []int {
	dir := normalizeDirPath(cwd)
	if dir == "" || runtime.GOOS == "windows" {
		return []int{}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, "lsof", "-nP", "-iTCP", "-sTCP:LISTEN", "-F", "pn").Output()
	if err != nil || len(out) == 0 {
		return []int{}
	}
	pidPorts := parseLsofListenPorts(string(out))
	if len(pidPorts) == 0 {
		return []int{}
	}
	pids := make([]string, 0, len(pidPorts))
	for pid := range pidPorts {
		pids = append(pids, pid)
	}
	cwdOut, err := exec.CommandContext(ctx, "lsof", "-a", "-d", "cwd", "-Fn", "-p", strings.Join(pids, ",")).Output()
	if err != nil || len(cwdOut) == 0 {
		return []int{}
	}
	matched := map[int]struct{}{}
	curPID := ""
	for _, line := range strings.Split(string(cwdOut), "\n") {
		if strings.HasPrefix(line, "p") {
			curPID = strings.TrimSpace(line[1:])
		} else if strings.HasPrefix(line, "n") && curPID != "" {
			procDir := normalizeDirPath(strings.TrimSpace(line[1:]))
			if procDir == dir || strings.HasPrefix(procDir, dir+string(filepath.Separator)) {
				for _, port := range pidPorts[curPID] {
					matched[port] = struct{}{}
				}
			}
		}
	}
	ports := make([]int, 0, len(matched))
	for p := range matched {
		ports = append(ports, p)
	}
	sort.Ints(ports)
	return ports
}

// parseLsofListenPorts parses `lsof -nP -iTCP -sTCP:LISTEN -F pn` output into
// pid -> unique local TCP ports (excluding system/ephemeral SuperLeo ports).
func parseLsofListenPorts(raw string) map[string][]int {
	res := map[string][]int{}
	seen := map[string]map[int]struct{}{}
	curPID := ""
	for _, line := range strings.Split(raw, "\n") {
		if strings.HasPrefix(line, "p") {
			curPID = strings.TrimSpace(line[1:])
			continue
		}
		if !strings.HasPrefix(line, "n") || curPID == "" {
			continue
		}
		addr := strings.TrimSpace(line[1:])
		idx := strings.LastIndex(addr, ":")
		if idx < 0 || idx+1 >= len(addr) {
			continue
		}
		portStr := addr[idx+1:]
		if sp := strings.IndexAny(portStr, " \t("); sp >= 0 {
			portStr = portStr[:sp]
		}
		port, err := strconv.Atoi(portStr)
		if err != nil || port < 1024 || port > 65535 || port == 43119 || port == 43781 || port == 43782 {
			continue
		}
		if seen[curPID] == nil {
			seen[curPID] = map[int]struct{}{}
		}
		if _, dup := seen[curPID][port]; !dup {
			seen[curPID][port] = struct{}{}
			res[curPID] = append(res[curPID], port)
		}
	}
	return res
}
