package acp

// Standard ACP Server -> Client capability handlers:
//   - fs/read_text_file
//   - fs/write_text_file
//   - terminal/create, terminal/output, terminal/wait_for_exit, terminal/kill, terminal/release
//
// These enable any spec-compliant ACP agent (not just self-contained ones like
// agy/grok) to read/write files and run shell commands through SuperLeo.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
)

type acpTerminal struct {
	id        string
	cmd       *exec.Cmd
	cancel    context.CancelFunc
	mu        sync.Mutex
	buf       bytes.Buffer
	limit     int
	truncated bool
	done      chan struct{}
	exitCode  int
	hasExit   bool
}

func (t *acpTerminal) Write(p []byte) (int, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.limit > 0 && t.buf.Len()+len(p) > t.limit {
		remain := t.limit - t.buf.Len()
		if remain > 0 {
			_, _ = t.buf.Write(p[:remain])
		}
		t.truncated = true
		return len(p), nil
	}
	return t.buf.Write(p)
}

func (t *acpTerminal) snapshot() (output string, truncated bool, exitCode *int) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.hasExit {
		c := t.exitCode
		return t.buf.String(), t.truncated, &c
	}
	return t.buf.String(), t.truncated, nil
}

func (t *acpTerminal) kill() {
	if t.cancel != nil {
		t.cancel()
	}
	if t.cmd != nil && t.cmd.Process != nil {
		_ = t.cmd.Process.Kill()
	}
}

type termManager struct {
	mu   sync.Mutex
	seq  atomic.Int64
	list map[string]*acpTerminal
}

func newTermManager() *termManager {
	return &termManager{list: map[string]*acpTerminal{}}
}

func (tm *termManager) closeAll() {
	if tm == nil {
		return
	}
	tm.mu.Lock()
	all := make([]*acpTerminal, 0, len(tm.list))
	for _, t := range tm.list {
		all = append(all, t)
	}
	tm.list = map[string]*acpTerminal{}
	tm.mu.Unlock()
	for _, t := range all {
		t.kill()
	}
}

func (c *Client) resolvePath(raw string) (string, error) {
	p := strings.TrimSpace(raw)
	if p == "" {
		return "", errors.New("path is empty")
	}
	if !filepath.IsAbs(p) && c.cfg.Dir != "" {
		p = filepath.Join(c.cfg.Dir, p)
	}
	return filepath.Clean(p), nil
}

func (c *Client) handleClientToolRequest(rawID json.RawMessage, method string, params json.RawMessage) bool {
	var (
		res any
		err error
	)
	switch method {
	case "fs/read_text_file":
		res, err = c.handleFSRead(params)
	case "fs/write_text_file":
		res, err = c.handleFSWrite(params)
	case "terminal/create":
		res, err = c.handleTermCreate(params)
	case "terminal/output":
		res, err = c.handleTermOutput(params)
	case "terminal/wait_for_exit":
		res, err = c.handleTermWait(params)
	case "terminal/kill":
		res, err = c.handleTermKill(params)
	case "terminal/release":
		res, err = c.handleTermRelease(params)
	default:
		return false
	}
	if err != nil {
		_ = c.writeJSON(map[string]any{
			"jsonrpc": "2.0",
			"id":      rawID,
			"error":   map[string]any{"code": -32000, "message": err.Error()},
		})
		return true
	}
	if res == nil {
		res = map[string]any{}
	}
	_ = c.writeJSON(map[string]any{
		"jsonrpc": "2.0",
		"id":      rawID,
		"result":  res,
	})
	return true
}

func (c *Client) handleFSRead(params json.RawMessage) (any, error) {
	var p struct {
		Path  string `json:"path"`
		Line  int    `json:"line"`
		Limit int    `json:"limit"`
	}
	if err := json.Unmarshal(params, &p); err != nil {
		return nil, err
	}
	path, err := c.resolvePath(p.Path)
	if err != nil {
		return nil, err
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	text := string(data)
	if p.Line > 0 || p.Limit > 0 {
		lines := strings.Split(text, "\n")
		start := 0
		if p.Line > 1 {
			start = p.Line - 1
		}
		if start > len(lines) {
			start = len(lines)
		}
		end := len(lines)
		if p.Limit > 0 && start+p.Limit < end {
			end = start + p.Limit
		}
		text = strings.Join(lines[start:end], "\n")
	}
	return map[string]any{"content": text}, nil
}

func (c *Client) handleFSWrite(params json.RawMessage) (any, error) {
	if c.cfg.ReadOnly {
		return nil, errors.New("write not allowed in read-only mode")
	}
	var p struct {
		Path    string `json:"path"`
		Content string `json:"content"`
	}
	if err := json.Unmarshal(params, &p); err != nil {
		return nil, err
	}
	path, err := c.resolvePath(p.Path)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, err
	}
	if err := os.WriteFile(path, []byte(p.Content), 0o644); err != nil {
		return nil, err
	}
	return map[string]any{}, nil
}

func (c *Client) handleTermCreate(params json.RawMessage) (any, error) {
	if c.cfg.ReadOnly {
		return nil, errors.New("terminal not allowed in read-only mode")
	}
	var p struct {
		Command         string   `json:"command"`
		Args            []string `json:"args"`
		Cwd             string   `json:"cwd"`
		Env             []EnvVar `json:"env"`
		OutputByteLimit int      `json:"outputByteLimit"`
	}
	if err := json.Unmarshal(params, &p); err != nil {
		return nil, err
	}
	if strings.TrimSpace(p.Command) == "" {
		return nil, errors.New("command is empty")
	}
	dir := c.cfg.Dir
	if strings.TrimSpace(p.Cwd) != "" {
		if resolved, err := c.resolvePath(p.Cwd); err == nil {
			dir = resolved
		}
	}
	tctx, cancel := context.WithCancel(c.life)
	cmd := exec.CommandContext(tctx, p.Command, p.Args...)
	cmd.Dir = dir
	if len(p.Env) > 0 {
		extras := make([]string, 0, len(p.Env))
		for _, kv := range p.Env {
			extras = append(extras, kv.Name+"="+kv.Value)
		}
		cmd.Env = mergeEnv(os.Environ(), extras)
	}
	limit := p.OutputByteLimit
	if limit <= 0 {
		limit = 256 * 1024
	}
	term := &acpTerminal{
		id:     "term-" + strconv.FormatInt(c.terms.seq.Add(1), 10),
		cmd:    cmd,
		cancel: cancel,
		limit:  limit,
		done:   make(chan struct{}),
	}
	cmd.Stdout = term
	cmd.Stderr = term
	if err := cmd.Start(); err != nil {
		cancel()
		return nil, fmt.Errorf("terminal start: %w", err)
	}
	c.terms.mu.Lock()
	c.terms.list[term.id] = term
	c.terms.mu.Unlock()
	go func() {
		err := cmd.Wait()
		code := 0
		if err != nil {
			var ee *exec.ExitError
			if errors.As(err, &ee) {
				code = ee.ExitCode()
			} else {
				code = 1
			}
		}
		term.mu.Lock()
		term.exitCode = code
		term.hasExit = true
		term.mu.Unlock()
		close(term.done)
	}()
	return map[string]any{"terminalId": term.id}, nil
}

func (c *Client) lookupTerm(params json.RawMessage) (*acpTerminal, error) {
	var p struct {
		TerminalID string `json:"terminalId"`
	}
	if err := json.Unmarshal(params, &p); err != nil {
		return nil, err
	}
	c.terms.mu.Lock()
	t := c.terms.list[p.TerminalID]
	c.terms.mu.Unlock()
	if t == nil {
		return nil, fmt.Errorf("unknown terminal %q", p.TerminalID)
	}
	return t, nil
}

func (c *Client) handleTermOutput(params json.RawMessage) (any, error) {
	t, err := c.lookupTerm(params)
	if err != nil {
		return nil, err
	}
	out, trunc, code := t.snapshot()
	res := map[string]any{"output": out, "truncated": trunc}
	if code != nil {
		res["exitStatus"] = map[string]any{"exitCode": *code}
	}
	return res, nil
}

func (c *Client) handleTermWait(params json.RawMessage) (any, error) {
	t, err := c.lookupTerm(params)
	if err != nil {
		return nil, err
	}
	select {
	case <-t.done:
	case <-c.life.Done():
		return nil, c.life.Err()
	}
	_, _, code := t.snapshot()
	exitCode := 0
	if code != nil {
		exitCode = *code
	}
	return map[string]any{"exitCode": exitCode}, nil
}

func (c *Client) handleTermKill(params json.RawMessage) (any, error) {
	t, err := c.lookupTerm(params)
	if err != nil {
		return nil, err
	}
	t.kill()
	return map[string]any{}, nil
}

func (c *Client) handleTermRelease(params json.RawMessage) (any, error) {
	var p struct {
		TerminalID string `json:"terminalId"`
	}
	if err := json.Unmarshal(params, &p); err != nil {
		return nil, err
	}
	c.terms.mu.Lock()
	t := c.terms.list[p.TerminalID]
	delete(c.terms.list, p.TerminalID)
	c.terms.mu.Unlock()
	if t != nil {
		t.kill()
	}
	return map[string]any{}, nil
}
