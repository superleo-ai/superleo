//go:build !windows

package app

import (
	"encoding/base64"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"

	"github.com/creack/pty"
	"github.com/google/uuid"
)

func defaultShell() string {
	if sh := os.Getenv("SHELL"); sh != "" {
		if st, err := os.Stat(sh); err == nil && !st.IsDir() {
			return sh
		}
	}
	for _, cand := range []string{"/bin/zsh", "/bin/bash", "/bin/sh"} {
		if st, err := os.Stat(cand); err == nil && !st.IsDir() {
			return cand
		}
	}
	return "/bin/sh"
}

func (a *App) startPTYSession(dir string, cols, rows int) (TermSession, error) {
	shell := defaultShell()
	args := []string{}
	base := filepath.Base(shell)
	if base == "zsh" || base == "bash" || base == "fish" {
		args = append(args, "-l")
	}
	cmd := exec.Command(shell, args...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(),
		"TERM=xterm-256color",
		"COLORTERM=truecolor",
		"SUPERLEO_TERMINAL=1",
	)

	ws := &pty.Winsize{
		Rows: uint16(rows),
		Cols: uint16(cols),
	}
	ptmx, err := pty.StartWithSize(cmd, ws)
	if err != nil {
		return TermSession{}, err
	}

	id := "term-" + uuid.NewString()[:8]
	meta := TermSession{
		ID:        id,
		Cwd:       dir,
		Title:     termTitleFor(dir, shell),
		Shell:     base,
		Cols:      cols,
		Rows:      rows,
		Alive:     true,
		StartedAt: time.Now(),
	}
	h := &termHandle{
		meta: meta,
		cmd:  cmd,
		ptmx: ptmx,
		resize: func(c, r int) error {
			return pty.Setsize(ptmx, &pty.Winsize{Cols: uint16(c), Rows: uint16(r)})
		},
		kill: func() {
			if cmd.Process != nil {
				// Kill the shell's process group cleanly so child dev servers
				// or tests do not linger after closing the terminal tab.
				_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGHUP)
				_ = cmd.Process.Kill()
			}
		},
	}

	st := a.termStoreOf()
	st.mu.Lock()
	st.sessions[id] = h
	st.mu.Unlock()

	go a.pumpPTY(h, ptmx, cmd)
	return meta, nil
}

func (a *App) pumpPTY(h *termHandle, ptmx *os.File, cmd *exec.Cmd) {
	id := h.meta.ID
	chunks := make(chan []byte, 64)
	doneRead := make(chan struct{})

	go func() {
		defer close(doneRead)
		buf := make([]byte, 4096)
		for {
			n, err := ptmx.Read(buf)
			if n > 0 {
				cp := make([]byte, n)
				copy(cp, buf[:n])
				h.appendBuf(cp)
				chunks <- cp
			}
			if err != nil {
				if !errors.Is(err, io.EOF) {
					// On Linux/macOS closing the slave side surfaces EIO.
				}
				return
			}
		}
	}()

	var pending []byte
	flush := func() {
		if len(pending) == 0 {
			return
		}
		b64 := base64.StdEncoding.EncodeToString(pending)
		pending = pending[:0]
		a.emit("term:data", map[string]any{"id": id, "b64": b64})
	}

	ticker := time.NewTicker(termFlushEvery)
	defer ticker.Stop()

loop:
	for {
		select {
		case c := <-chunks:
			pending = append(pending, c...)
			if len(pending) >= termFlushChunk {
				flush()
			}
		case <-ticker.C:
			flush()
		case <-doneRead:
			for {
				select {
				case c := <-chunks:
					pending = append(pending, c...)
				default:
					flush()
					break loop
				}
			}
		}
	}

	exitCode := 0
	if err := cmd.Wait(); err != nil {
		var exitErr *exec.ExitError
		if errors.As(err, &exitErr) {
			exitCode = exitErr.ExitCode()
		} else {
			exitCode = 1
		}
	}
	_ = ptmx.Close()

	h.mu.Lock()
	h.meta.Alive = false
	h.meta.ExitCode = exitCode
	h.mu.Unlock()
	a.emit("term:exit", map[string]any{"id": id, "exitCode": exitCode})
}
