package app

// Embedded interactive PTY terminal manager for the Coding Workbench.
//
// Each workspace or worktree can spawn one or more interactive login shells
// whose output is streamed via "term:data" (base64 chunks coalesced every
// ~16ms) and "term:exit" events. Works identically inside the native Wails
// desktop window and over `superleo serve` SSE.

import (
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"os/exec"
	"path/filepath"
	"sort"
	"sync"
	"time"
)

// TermSession describes an interactive PTY shell owned by SuperLeo.
type TermSession struct {
	ID        string    `json:"id"`
	Cwd       string    `json:"cwd"`
	Title     string    `json:"title"`
	Shell     string    `json:"shell"`
	Cols      int       `json:"cols"`
	Rows      int       `json:"rows"`
	Alive     bool      `json:"alive"`
	ExitCode  int       `json:"exitCode,omitempty"`
	StartedAt time.Time `json:"startedAt"`
}

const (
	termMaxSessions = 16
	termRingLimit   = 64 << 10
	termFlushEvery  = 16 * time.Millisecond
	termFlushChunk  = 8 << 10
)

type termHandle struct {
	meta   TermSession
	cmd    *exec.Cmd
	ptmx   io.ReadWriteCloser
	resize func(cols, rows int) error
	kill   func()

	mu  sync.Mutex
	buf []byte
}

func (h *termHandle) appendBuf(p []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.buf = append(h.buf, p...)
	if len(h.buf) > termRingLimit {
		h.buf = append([]byte(nil), h.buf[len(h.buf)-termRingLimit:]...)
	}
}

func (h *termHandle) snapshotBuf() []byte {
	h.mu.Lock()
	defer h.mu.Unlock()
	return append([]byte(nil), h.buf...)
}

type termStore struct {
	mu       sync.Mutex
	sessions map[string]*termHandle
}

func (a *App) termStoreOf() *termStore {
	a.termsOnce.Do(func() {
		a.terms = &termStore{sessions: map[string]*termHandle{}}
	})
	return a.terms
}

// TermStart launches a new interactive shell PTY in cwd.
func (a *App) TermStart(cwd string, cols, rows int) (TermSession, error) {
	dir, err := a.codingDir(cwd)
	if err != nil {
		return TermSession{}, err
	}
	if cols <= 0 {
		cols = 100
	}
	if rows <= 0 {
		rows = 24
	}
	st := a.termStoreOf()
	st.mu.Lock()
	aliveCount := 0
	for _, h := range st.sessions {
		if h.meta.Alive {
			aliveCount++
		}
	}
	st.mu.Unlock()
	if aliveCount >= termMaxSessions {
		return TermSession{}, fmt.Errorf("too many open terminals (limit %d)", termMaxSessions)
	}
	return a.startPTYSession(dir, cols, rows)
}

// TermList lists active and recently exited PTY terminal sessions.
func (a *App) TermList() []TermSession {
	st := a.termStoreOf()
	st.mu.Lock()
	defer st.mu.Unlock()
	out := make([]TermSession, 0, len(st.sessions))
	for _, h := range st.sessions {
		h.mu.Lock()
		meta := h.meta
		h.mu.Unlock()
		out = append(out, meta)
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].StartedAt.Before(out[j].StartedAt)
	})
	return out
}

// TermWrite sends UTF-8 input (keystrokes, commands, control codes) to a PTY.
func (a *App) TermWrite(id, data string) error {
	if data == "" {
		return nil
	}
	h := a.termGet(id)
	if h == nil {
		return fmt.Errorf("no terminal %s", id)
	}
	h.mu.Lock()
	alive := h.meta.Alive
	w := h.ptmx
	h.mu.Unlock()
	if !alive || w == nil {
		return errors.New("terminal has exited")
	}
	_, err := io.WriteString(w, data)
	return err
}

// TermResize updates the terminal's PTY dimensions.
func (a *App) TermResize(id string, cols, rows int) error {
	if cols <= 0 || rows <= 0 {
		return nil
	}
	h := a.termGet(id)
	if h == nil {
		return fmt.Errorf("no terminal %s", id)
	}
	h.mu.Lock()
	fn := h.resize
	alive := h.meta.Alive
	if alive {
		h.meta.Cols = cols
		h.meta.Rows = rows
	}
	h.mu.Unlock()
	if !alive || fn == nil {
		return nil
	}
	return fn(cols, rows)
}

// TermReadBuffer returns the recent output buffer (base64-encoded) for re-attaching
// xterm.js after switching views or threads.
func (a *App) TermReadBuffer(id string) (string, error) {
	h := a.termGet(id)
	if h == nil {
		return "", fmt.Errorf("no terminal %s", id)
	}
	return base64.StdEncoding.EncodeToString(h.snapshotBuf()), nil
}

// TermClose terminates a terminal session and removes it from the list.
func (a *App) TermClose(id string) error {
	st := a.termStoreOf()
	st.mu.Lock()
	h := st.sessions[id]
	delete(st.sessions, id)
	st.mu.Unlock()
	if h == nil {
		return nil
	}
	h.close()
	return nil
}

func (a *App) termGet(id string) *termHandle {
	st := a.termStoreOf()
	st.mu.Lock()
	defer st.mu.Unlock()
	return st.sessions[id]
}

func (h *termHandle) close() {
	h.mu.Lock()
	kill := h.kill
	ptmx := h.ptmx
	h.meta.Alive = false
	h.mu.Unlock()
	if kill != nil {
		kill()
	}
	if ptmx != nil {
		_ = ptmx.Close()
	}
}

func (a *App) stopTerminals() {
	if a.terms == nil {
		return
	}
	a.terms.mu.Lock()
	list := make([]*termHandle, 0, len(a.terms.sessions))
	for id, h := range a.terms.sessions {
		list = append(list, h)
		delete(a.terms.sessions, id)
	}
	a.terms.mu.Unlock()
	for _, h := range list {
		h.close()
	}
}

func termTitleFor(cwd, shell string) string {
	base := filepath.Base(cwd)
	sh := filepath.Base(shell)
	if base == "" || base == "." || base == "/" {
		return sh
	}
	return base
}
