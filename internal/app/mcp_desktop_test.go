package app

import (
	"context"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestMCPDesktopToolsReportDisabledCleanly(t *testing.T) {
	t.Setenv("SUPERLEO_HOME", t.TempDir())
	a := NewApp()
	base, _ := gatedServer(t, a)
	minted, err := a.CreateQueenToken("grok-queen")
	if err != nil {
		t.Fatal(err)
	}
	queen := mcpAs(t, base, minted.Token)

	res, err := queen.CallTool(context.Background(), &mcp.CallToolParams{
		Name:      "superleo_desktop_windows",
		Arguments: map[string]any{},
	})
	if err != nil {
		t.Fatalf("CallTool transport error: %v", err)
	}
	if !res.IsError {
		t.Fatalf("expected IsError when desktop control is off, got: %+v", res)
	}
	var text string
	if len(res.Content) > 0 {
		if tc, ok := res.Content[0].(*mcp.TextContent); ok {
			text = tc.Text
		}
	}
	if !strings.Contains(text, "switched off") {
		t.Fatalf("expected clear disabled message, got %q", text)
	}
}
