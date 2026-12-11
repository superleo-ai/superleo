package debate

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// GitRun executes git in dir with extra env variables and a 90s timeout.
func GitRun(dir string, env []string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "git", args...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), env...)
	var out, errb bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &errb
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(errb.String())
		if msg == "" {
			msg = err.Error()
		}
		return "", fmt.Errorf("git %s: %s", args[0], msg)
	}
	return out.String(), nil
}

// GitHead is the commit dir is at, "" outside a repository or with none yet.
func GitHead(dir string) string {
	out, err := GitRun(dir, nil, "rev-parse", "--verify", "-q", "HEAD")
	if err != nil {
		return ""
	}
	return strings.TrimSpace(out)
}

// GitSnapshot is a git tree of dir's whole working tree, untracked files
// included and ignored ones not, made in a throwaway index: nothing in the
// repository's own index or status moves.
func GitSnapshot(dir string) (string, error) {
	if _, err := GitRun(dir, nil, "rev-parse", "--is-inside-work-tree"); err != nil {
		return "", errors.New("not a git repository")
	}
	tmp, err := os.MkdirTemp("", "superleo-snap-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(tmp)
	env := []string{"GIT_INDEX_FILE=" + filepath.Join(tmp, "index")}
	if GitHead(dir) != "" {
		if _, err := GitRun(dir, env, "read-tree", "HEAD"); err != nil {
			return "", err
		}
	}
	if _, err := GitRun(dir, env, "add", "-A", "--", ":/"); err != nil {
		return "", err
	}
	out, err := GitRun(dir, env, "write-tree")
	return strings.TrimSpace(out), err
}

// GitChange is the diff between two snapshots: the text and how much it is.
func GitChange(dir, base, head string) (string, DiffStat, error) {
	var st DiffStat
	num, err := GitRun(dir, nil, "diff", "--numstat", "--no-color", "--no-ext-diff", base, head)
	if err != nil {
		return "", st, err
	}
	st = ParseNumstat(num)
	text, err := GitRun(dir, nil, "diff", "--no-color", "--no-ext-diff", base, head)
	return text, st, err
}
