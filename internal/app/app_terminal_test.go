//go:build !windows

package app

import (
	"encoding/base64"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestEmbeddedPTYTerminalLifecycle(t *testing.T) {
	a, repo := setupGitTestRepo(t)

	var (
		mu   sync.Mutex
		out  strings.Builder
		exit = make(chan int, 1)
	)
	a.emitFn = func(name string, payload map[string]any) {
		switch name {
		case "term:data":
			if b64, ok := payload["b64"].(string); ok {
				if raw, err := base64.StdEncoding.DecodeString(b64); err == nil {
					mu.Lock()
					out.Write(raw)
					mu.Unlock()
				}
			}
		case "term:exit":
			code, _ := payload["exitCode"].(int)
			select {
			case exit <- code:
			default:
			}
		}
	}

	sess, err := a.TermStart(repo, 90, 24)
	if err != nil {
		t.Fatalf("TermStart: %v", err)
	}
	defer a.stopTerminals()

	if !sess.Alive || sess.ID == "" {
		t.Fatalf("unexpected session: %+v", sess)
	}
	if err := a.TermResize(sess.ID, 120, 32); err != nil {
		t.Fatalf("TermResize: %v", err)
	}
	if err := a.TermWrite(sess.ID, "printf 'SUPERLEO_PTY_OK\\n'\n"); err != nil {
		t.Fatalf("TermWrite: %v", err)
	}

	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		mu.Lock()
		got := out.String()
		mu.Unlock()
		if strings.Contains(got, "SUPERLEO_PTY_OK") {
			break
		}
		time.Sleep(30 * time.Millisecond)
	}
	mu.Lock()
	got := out.String()
	mu.Unlock()
	if !strings.Contains(got, "SUPERLEO_PTY_OK") {
		t.Fatalf("expected SUPERLEO_PTY_OK in PTY output, got %q", got)
	}

	// Ring buffer captures the output for re-attach.
	bufB64, err := a.TermReadBuffer(sess.ID)
	if err != nil {
		t.Fatalf("TermReadBuffer: %v", err)
	}
	bufRaw, err := base64.StdEncoding.DecodeString(bufB64)
	if err != nil || !strings.Contains(string(bufRaw), "SUPERLEO_PTY_OK") {
		t.Fatalf("expected ring buffer to contain output, got %q (err=%v)", string(bufRaw), err)
	}

	if err := a.TermWrite(sess.ID, "exit 0\n"); err != nil {
		t.Fatalf("TermWrite exit: %v", err)
	}
	select {
	case code := <-exit:
		if code != 0 {
			t.Fatalf("expected exit 0, got %d", code)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for term:exit")
	}

	if err := a.TermClose(sess.ID); err != nil {
		t.Fatalf("TermClose: %v", err)
	}
	if list := a.TermList(); len(list) != 0 {
		t.Fatalf("expected empty TermList after close, got %+v", list)
	}
}
