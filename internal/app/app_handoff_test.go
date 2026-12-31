package app

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/liliang-cn/superleo/internal/backend"
)

func initTestGitRepo(t *testing.T, dir, remoteURL string) {
	t.Helper()
	run := func(args ...string) {
		t.Helper()
		cmd := exec.Command("git", args...)
		cmd.Dir = dir
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, string(out))
		}
	}
	run("init", "-q")
	run("config", "user.email", "test@example.com")
	run("config", "user.name", "Test")
	if err := os.WriteFile(filepath.Join(dir, "main.go"), []byte("package main\nfunc main() { println(\"v1\") }\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	run("add", "main.go")
	run("commit", "-q", "-m", "initial")
	if remoteURL != "" {
		run("remote", "add", "origin", remoteURL)
	}
}

func TestWorkspaceSnapshotAndPatchSyncToWorktree(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("SUPERLEO_HOME", filepath.Join(home, ".superleo"))

	// Create two clones/repos representing "remote" (Air) and "local" (Pro).
	remoteRepo := filepath.Join(home, "air-qi")
	localRepo := filepath.Join(home, "pro-qi")
	if err := os.MkdirAll(remoteRepo, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(localRepo, 0o755); err != nil {
		t.Fatal(err)
	}
	initTestGitRepo(t, remoteRepo, "git@github.com:qilang/qi.git")
	initTestGitRepo(t, localRepo, "https://github.com/qilang/qi.git")

	// Modify a tracked file and add an untracked text file on the "remote" repo.
	if err := os.WriteFile(filepath.Join(remoteRepo, "main.go"), []byte("package main\nfunc main() { println(\"v2 from air\") }\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(remoteRepo, "notes.txt"), []byte("pending admin portal fixes\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	a := NewApp()
	a.settings = &backend.Settings{
		WorkspaceDir:   home,
		ExternalAgents: backend.ExternalAgents{Enabled: true, Roots: []string{home}},
	}
	if err := a.settings.Save(); err != nil {
		t.Fatal(err)
	}
	snap, err := a.WorkspaceSnapshot(remoteRepo)
	if err != nil {
		t.Fatalf("WorkspaceSnapshot: %v", err)
	}
	if !snap.IsGit || snap.DirtyFiles != 2 || !strings.Contains(snap.Patch, "v2 from air") {
		t.Fatalf("unexpected snapshot: %+v", snap)
	}
	if len(snap.Untracked) != 1 || snap.Untracked[0].Path != "notes.txt" {
		t.Fatalf("expected untracked notes.txt, got %+v", snap.Untracked)
	}

	// Normalized remote URL matching works across SSH vs HTTPS remotes!
	if normalizeGitRemote("git@github.com:qilang/qi.git") != normalizeGitRemote("https://github.com/qilang/qi.git") {
		t.Fatalf("expected normalized remotes to match")
	}
	if _, err := a.PinCodingProject(localRepo); err != nil {
		t.Fatalf("PinCodingProject: %v", err)
	}
	// Clear HomeRel/RepoRoot so matching must rely on RemoteURL against localRepo.
	snapForMatch := snap
	snapForMatch.Cwd = "/Users/other/qi"
	snapForMatch.RepoRoot = "/Users/other/qi"
	snapForMatch.HomeRel = "other/qi"
	matched := a.findMatchingLocalRepo(snapForMatch)
	if matched == "" {
		t.Fatalf("expected remote URL to match localRepo %s", localRepo)
	}

	// Spin up an isolated local worktree and apply the remote patch + untracked file cleanly!
	wt, err := a.CodingWorktreeCreate(matched, "handoff/air-test", "")
	if err != nil {
		t.Fatalf("CodingWorktreeCreate: %v", err)
	}
	if err := applyHandoffPatch(wt.Path, snap.Patch); err != nil {
		t.Fatalf("applyHandoffPatch: %v", err)
	}
	if err := writeHandoffUntracked(wt.Path, snap.Untracked[0]); err != nil {
		t.Fatalf("writeHandoffUntracked: %v", err)
	}
	gotMain, err := os.ReadFile(filepath.Join(wt.Path, "main.go"))
	if err != nil || !strings.Contains(string(gotMain), "v2 from air") {
		t.Fatalf("expected patched main.go in worktree, got %q err=%v", string(gotMain), err)
	}
	gotNotes, err := os.ReadFile(filepath.Join(wt.Path, "notes.txt"))
	if err != nil || !strings.Contains(string(gotNotes), "pending admin portal fixes") {
		t.Fatalf("expected untracked notes.txt in worktree, got %q err=%v", string(gotNotes), err)
	}
	// Ensure local main checkout stayed completely clean!
	origMain, _ := os.ReadFile(filepath.Join(localRepo, "main.go"))
	if strings.Contains(string(origMain), "v2 from air") {
		t.Fatalf("local main checkout should never be dirtied by worktree handoff!")
	}
	// Unsafe paths are rejected.
	if err := writeHandoffUntracked(wt.Path, HandoffFile{Path: "../escape.txt", Content: "no"}); err == nil {
		t.Fatalf("expected unsafe path to be rejected")
	}
}
