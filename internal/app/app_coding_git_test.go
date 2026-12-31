package app

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/liliang-cn/superleo/internal/backend"
	"github.com/liliang-cn/superleo/internal/debate"
)

func setupGitTestRepo(t *testing.T) (*App, string) {
	t.Helper()
	home := t.TempDir()
	t.Setenv("SUPERLEO_DATA_DIR", filepath.Join(home, "data"))
	ws := filepath.Join(home, "ws")
	repo := filepath.Join(home, "repos", "demo-app")
	if err := os.MkdirAll(ws, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(repo, 0o755); err != nil {
		t.Fatal(err)
	}
	run := func(args ...string) {
		t.Helper()
		if _, err := debate.GitRun(repo, nil, args...); err != nil {
			t.Fatalf("git %v: %v", args, err)
		}
	}
	run("init", "-b", "main")
	run("config", "user.name", "Test Dev")
	run("config", "user.email", "dev@example.com")
	if err := os.WriteFile(filepath.Join(repo, "README.md"), []byte("# demo\nline 2\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(repo, "src"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(repo, "src", "main.go"), []byte("package main\n\nfunc main() {}\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	run("add", "-A")
	run("commit", "-m", "Initial commit")

	a := NewApp()
	a.settings = &backend.Settings{
		WorkspaceDir: ws,
		ExternalAgents: backend.ExternalAgents{
			Enabled: true,
			Roots:   []string{filepath.Join(home, "repos")},
		},
	}
	return a, repo
}

func TestCodingGitStatusDiffStageRevertCommitAndBranches(t *testing.T) {
	a, repo := setupGitTestRepo(t)

	// 1. Clean initial status.
	st, err := a.CodingGitStatus(repo, "")
	if err != nil {
		t.Fatalf("CodingGitStatus: %v", err)
	}
	if !st.IsGit || st.Branch != "main" || len(st.Files) != 0 || st.IsWorktree {
		t.Fatalf("unexpected clean status: %+v", st)
	}

	// 2. Modify tracked file and create untracked file.
	if err := os.WriteFile(filepath.Join(repo, "README.md"), []byte("# demo\nline 2\nline 3\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(repo, "src", "helper.go"), []byte("package main\n\nfunc helper() int { return 42 }\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	st, err = a.CodingGitStatus(repo, "")
	if err != nil {
		t.Fatalf("CodingGitStatus dirty: %v", err)
	}
	if len(st.Files) != 2 {
		t.Fatalf("expected 2 changed files, got %d: %+v", len(st.Files), st.Files)
	}
	if st.TotalAdd < 4 {
		t.Fatalf("expected TotalAdd >= 4 (1 modified + 3 untracked), got %d", st.TotalAdd)
	}

	// 3. Unified working diff includes both modified and untracked files.
	diffRes, err := a.CodingGitDiff(repo, "", "working", "")
	if err != nil {
		t.Fatalf("CodingGitDiff working: %v", err)
	}
	if !strings.Contains(diffRes.Diff, "README.md") || !strings.Contains(diffRes.Diff, "src/helper.go") || !strings.Contains(diffRes.Diff, "+func helper()") {
		t.Fatalf("diff missing expected files/hunks:\n%s", diffRes.Diff)
	}

	// 4. Draft commit message works and never includes co-author trailers.
	draft, err := a.CodingGitDraftCommit(repo)
	if err != nil || draft == "" {
		t.Fatalf("CodingGitDraftCommit: %q, %v", draft, err)
	}
	if strings.Contains(strings.ToLower(draft), "co-authored") {
		t.Fatalf("unexpected co-author trailer in draft: %q", draft)
	}

	// 5. Stage one file, verify staged diff, then unstage.
	if err := a.CodingGitStage(repo, []string{"README.md"}, false); err != nil {
		t.Fatalf("stage: %v", err)
	}
	stagedDiff, err := a.CodingGitDiff(repo, "", "staged", "")
	if err != nil {
		t.Fatalf("staged diff: %v", err)
	}
	if !strings.Contains(stagedDiff.Diff, "README.md") || strings.Contains(stagedDiff.Diff, "helper.go") {
		t.Fatalf("unexpected staged diff:\n%s", stagedDiff.Diff)
	}
	if err := a.CodingGitStage(repo, []string{"README.md"}, true); err != nil {
		t.Fatalf("unstage: %v", err)
	}

	// 6. Revert untracked file and verify removal.
	if err := a.CodingGitRevert(repo, "src/helper.go", true); err != nil {
		t.Fatalf("revert untracked: %v", err)
	}
	if _, err := os.Stat(filepath.Join(repo, "src", "helper.go")); !os.IsNotExist(err) {
		t.Fatalf("expected untracked file to be deleted")
	}

	// 7. Commit remaining change.
	res, err := a.CodingGitCommit(repo, "Update README", true, false)
	if err != nil {
		t.Fatalf("commit: %v", err)
	}
	if res.SHA == "" || res.Subject != "Update README" {
		t.Fatalf("unexpected commit result: %+v", res)
	}

	// 8. Branch creation and listing.
	if err := a.CodingGitCheckout(repo, "feat/dev-ux", true, "main"); err != nil {
		t.Fatalf("checkout -b: %v", err)
	}
	branches, err := a.CodingGitBranches(repo)
	if err != nil || len(branches) < 2 {
		t.Fatalf("branches: %+v, err=%v", branches, err)
	}
	foundCurrent := false
	for _, b := range branches {
		if b.Name == "feat/dev-ux" && b.Current {
			foundCurrent = true
		}
	}
	if !foundCurrent {
		t.Fatalf("expected feat/dev-ux to be current: %+v", branches)
	}
}

func TestCodingWorktreeLifecycleAndProjects(t *testing.T) {
	a, repo := setupGitTestRepo(t)

	// Projects discovery finds demo-app.
	projects := a.CodingProjects()
	if len(projects) == 0 {
		t.Fatalf("expected CodingProjects to find demo-app")
	}
	if projects[0].Name != "demo-app" || projects[0].Branch != "main" {
		t.Fatalf("unexpected project: %+v", projects[0])
	}

	// Create an isolated worktree.
	wt, err := a.CodingWorktreeCreate(repo, "sl/test-wt", "main")
	if err != nil {
		t.Fatalf("CodingWorktreeCreate: %v", err)
	}
	if wt.Branch != "sl/test-wt" || !wt.Managed || wt.Path == repo {
		t.Fatalf("unexpected worktree info: %+v", wt)
	}

	// cliCwd automatically allows the SuperLeo-managed worktree without changing cliAllowed.
	if got, err := a.codingDir(wt.Path); err != nil || got != wt.Path {
		t.Fatalf("codingDir(%s) failed: got=%s err=%v", wt.Path, got, err)
	}

	// Worktree status detects isWorktree and mainRepoRoot.
	wtSt, err := a.CodingGitStatus(wt.Path, "")
	if err != nil {
		t.Fatalf("worktree status: %v", err)
	}
	if !wtSt.IsWorktree || wtSt.Branch != "sl/test-wt" {
		t.Fatalf("expected linked worktree status, got %+v", wtSt)
	}

	// Make a commit inside the worktree and merge back into main.
	if err := os.WriteFile(filepath.Join(wt.Path, "WT.txt"), []byte("hello from worktree\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := a.CodingGitCommit(wt.Path, "Add WT.txt", true, false); err != nil {
		t.Fatalf("commit in worktree: %v", err)
	}
	if _, err := a.CodingWorktreeMerge(wt.Path, "main", true); err != nil {
		t.Fatalf("merge worktree: %v", err)
	}
	if _, err := os.Stat(filepath.Join(repo, "WT.txt")); err != nil {
		t.Fatalf("expected WT.txt in main repo after merge: %v", err)
	}
	if _, err := os.Stat(wt.Path); !os.IsNotExist(err) {
		t.Fatalf("expected worktree directory to be removed after merge")
	}

	// File search finds WT.txt and src/main.go.
	files, err := a.CodingListFiles(repo, "main")
	if err != nil {
		t.Fatalf("CodingListFiles: %v", err)
	}
	foundMain := false
	for _, f := range files {
		if f == "src/main.go" {
			foundMain = true
		}
	}
	if !foundMain {
		t.Fatalf("expected src/main.go in %v", files)
	}
}

func TestCodingPinExternalProject(t *testing.T) {
	a, _ := setupGitTestRepo(t)
	outside := t.TempDir()
	p, err := a.PinCodingProject(outside)
	if err != nil {
		t.Fatalf("PinCodingProject: %v", err)
	}
	if !p.Pinned {
		t.Fatalf("expected pinned project: %+v", p)
	}
	if _, err := a.codingDir(outside); err != nil {
		t.Fatalf("expected pinned dir to pass codingDir: %v", err)
	}
	if err := a.UnpinCodingProject(outside); err != nil {
		t.Fatalf("UnpinCodingProject: %v", err)
	}
	if _, err := a.codingDir(outside); err == nil {
		t.Fatalf("expected unpinned outside dir to be rejected by codingDir")
	}
}

func TestParseLsofListenPorts(t *testing.T) {
	raw := "p1234\nn127.0.0.1:5173\nn[::1]:5173\nn*:3000\nn127.0.0.1:43119\np5678\nn*:8080 (LISTEN)\n"
	got := parseLsofListenPorts(raw)
	if len(got["1234"]) != 2 || got["1234"][0] != 5173 || got["1234"][1] != 3000 {
		t.Fatalf("pid 1234 ports = %v, want [5173 3000]", got["1234"])
	}
	if len(got["5678"]) != 1 || got["5678"][0] != 8080 {
		t.Fatalf("pid 5678 ports = %v, want [8080]", got["5678"])
	}
}
