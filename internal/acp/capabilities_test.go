package acp

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestFSAndTerminalHandlers(t *testing.T) {
	dir := t.TempDir()
	c := &Client{
		cfg:   Config{Dir: dir, EnableClientTools: true},
		life:  context.Background(),
		terms: newTermManager(),
	}
	defer c.terms.closeAll()

	// Write + read text file (with line/limit slicing).
	writeParams, _ := json.Marshal(map[string]any{
		"path":    "sub/hello.txt",
		"content": "line1\nline2\nline3\nline4\n",
	})
	if _, err := c.handleFSWrite(writeParams); err != nil {
		t.Fatalf("handleFSWrite: %v", err)
	}
	readParams, _ := json.Marshal(map[string]any{
		"path":  "sub/hello.txt",
		"line":  2,
		"limit": 2,
	})
	res, err := c.handleFSRead(readParams)
	if err != nil {
		t.Fatalf("handleFSRead: %v", err)
	}
	gotContent := res.(map[string]any)["content"].(string)
	if gotContent != "line2\nline3" {
		t.Fatalf("read content = %q, want %q", gotContent, "line2\nline3")
	}

	// ReadOnly blocks writes and terminals.
	ro := &Client{cfg: Config{Dir: dir, ReadOnly: true}, life: context.Background(), terms: newTermManager()}
	if _, err := ro.handleFSWrite(writeParams); err == nil {
		t.Fatal("expected read-only write error")
	}

	// Terminal create -> wait_for_exit -> output -> release.
	createParams, _ := json.Marshal(map[string]any{
		"command": "sh",
		"args":    []string{"-c", "echo acp-term-ok"},
	})
	created, err := c.handleTermCreate(createParams)
	if err != nil {
		t.Fatalf("handleTermCreate: %v", err)
	}
	tid := created.(map[string]any)["terminalId"].(string)
	idParams, _ := json.Marshal(map[string]any{"terminalId": tid})
	waited, err := c.handleTermWait(idParams)
	if err != nil {
		t.Fatalf("handleTermWait: %v", err)
	}
	if waited.(map[string]any)["exitCode"].(int) != 0 {
		t.Fatalf("unexpected exitCode: %+v", waited)
	}
	outRes, err := c.handleTermOutput(idParams)
	if err != nil {
		t.Fatalf("handleTermOutput: %v", err)
	}
	if !strings.Contains(outRes.(map[string]any)["output"].(string), "acp-term-ok") {
		t.Fatalf("unexpected terminal output: %+v", outRes)
	}
	if _, err := c.handleTermRelease(idParams); err != nil {
		t.Fatalf("handleTermRelease: %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "sub", "hello.txt")); err != nil {
		t.Fatalf("expected written file to exist: %v", err)
	}
}
