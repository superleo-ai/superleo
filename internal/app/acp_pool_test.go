package app

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"testing"

	"github.com/liliang-cn/superleo/internal/backend"
)

func TestIsCustomACPTool(t *testing.T) {
	cases := []struct {
		tool backend.CodingTool
		want bool
	}{
		{backend.CodingTool{ID: "opencode", Command: "opencode acp"}, true},
		{backend.CodingTool{ID: "gemini", Command: "gemini --experimental-acp"}, true},
		{backend.CodingTool{ID: "qi-agent", Command: "qi-agent", Protocol: "acp"}, true},
		{backend.CodingTool{ID: "aider", Command: "aider --message {prompt}"}, false},
		{backend.CodingTool{ID: "plain", Command: "mycli run"}, false},
	}
	for _, tc := range cases {
		if got := isCustomACPTool(tc.tool); got != tc.want {
			t.Errorf("isCustomACPTool(%+v) = %v, want %v", tc.tool, got, tc.want)
		}
	}
}

func TestACPPromptBlocksEncodesImages(t *testing.T) {
	dir := t.TempDir()
	// Minimal valid 1x1 PNG header bytes.
	pngBytes := []byte{
		0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
		0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
	}
	imgPath := filepath.Join(dir, "shot.png")
	if err := os.WriteFile(imgPath, pngBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	prompt := sentImagesHeading + "\n- " + imgPath + "\n\nWhat is in this screenshot?"
	blocks := acpPromptBlocks(prompt)
	if len(blocks) != 2 {
		t.Fatalf("got %d blocks, want 2: %+v", len(blocks), blocks)
	}
	if blocks[0].Type != "text" || blocks[1].Type != "image" {
		t.Fatalf("unexpected block types: %+v", blocks)
	}
	if blocks[1].MimeType != "image/png" {
		t.Fatalf("mime = %q, want image/png", blocks[1].MimeType)
	}
	decoded, err := base64.StdEncoding.DecodeString(blocks[1].Data)
	if err != nil || len(decoded) != len(pngBytes) {
		t.Fatalf("decoded mismatch: err=%v len=%d", err, len(decoded))
	}
}
