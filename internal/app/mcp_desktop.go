package app

import (
	"context"
	"encoding/json"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type desktopWindowsIn struct {
	App string `json:"app,omitempty" jsonschema:"Only this app's windows (optional)"`
}

type desktopSnapshotIn struct {
	App      string `json:"app" jsonschema:"App name, as superleo_desktop_windows shows it"`
	WindowID string `json:"window_id,omitempty" jsonschema:"One window of the app, from superleo_desktop_windows (optional)"`
	Root     string `json:"root,omitempty" jsonschema:"Start from this @ref instead of the window (optional)"`
	Skeleton bool   `json:"skeleton,omitempty" jsonschema:"A shallow map with child counts on cut branches"`
}

type desktopFindIn struct {
	App   string `json:"app" jsonschema:"App name"`
	Role  string `json:"role,omitempty" jsonschema:"button, textfield, checkbox, menuitem… (optional)"`
	Name  string `json:"name,omitempty" jsonschema:"Accessible name or label (optional)"`
	Text  string `json:"text,omitempty" jsonschema:"Text in its name, value, title or description (optional)"`
	Exact bool   `json:"exact,omitempty" jsonschema:"Match the name exactly"`
}

type desktopGetIn struct {
	Ref      string `json:"ref" jsonschema:"Ref from superleo_desktop_snapshot or superleo_desktop_find"`
	Property string `json:"property,omitempty" jsonschema:"text (default), value, title, role, states or bounds"`
}

type desktopRefIn struct {
	Ref string `json:"ref" jsonschema:"Ref from superleo_desktop_snapshot or superleo_desktop_find"`
}

type desktopTypeIn struct {
	Ref  string `json:"ref" jsonschema:"Ref of the text field"`
	Text string `json:"text" jsonschema:"Text to insert"`
}

type desktopSetValueIn struct {
	Ref   string `json:"ref" jsonschema:"Ref of the element"`
	Value string `json:"value" jsonschema:"The new value"`
}

type desktopSelectIn struct {
	Ref   string `json:"ref" jsonschema:"Ref of the list or pop-up"`
	Value string `json:"value" jsonschema:"The option"`
}

type desktopScrollIn struct {
	Ref       string `json:"ref" jsonschema:"Ref of the element"`
	Direction string `json:"direction,omitempty" jsonschema:"up, down (default), left or right"`
	Amount    int    `json:"amount,omitempty" jsonschema:"Scroll units, default 3"`
}

type desktopPressIn struct {
	App   string `json:"app" jsonschema:"App name"`
	Combo string `json:"combo" jsonschema:"Key combo: return, escape, tab, cmd+f, shift+tab…"`
}

type desktopLaunchIn struct {
	App string `json:"app" jsonschema:"App name or bundle id, e.g. Calculator"`
}

func (a *App) mcpDesktopCall(ctx context.Context, op string, args map[string]any) (*mcp.CallToolResult, any, error) {
	a.mu.Lock()
	svc := a.svc
	a.mu.Unlock()
	out, err := svc.DesktopCall(ctx, op, args)
	if err != nil {
		return toolErr(err.Error())
	}
	if text, ok := out.(string); ok {
		var env struct {
			OK *bool `json:"ok"`
		}
		isErr := json.Unmarshal([]byte(text), &env) == nil && env.OK != nil && !*env.OK
		return &mcp.CallToolResult{
			IsError: isErr,
			Content: []mcp.Content{&mcp.TextContent{Text: text}},
		}, nil, nil
	}
	return toolOK(out)
}

// addDesktopMCPTools exposes SuperLeo's safe agent-desktop controls over /mcp
// so external Queen engines (Grok, Agy, Claude, Codex) and MCP clients can
// inspect and operate desktop apps with the same blocked-app, ref-tracking,
// and quit-combo protections as SuperLeo's own built-in agent.
func addDesktopMCPTools(s *mcp.Server, app *App) {
	mcp.AddTool(s, &mcp.Tool{
		Name:        "superleo_desktop_windows",
		Title:       "List open desktop app windows",
		Description: "List the open windows of the desktop apps on this machine (app, title, window id). Start here to find the app to work in.",
		Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true},
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in desktopWindowsIn) (*mcp.CallToolResult, any, error) {
		return app.mcpDesktopCall(ctx, "windows", map[string]any{"app": in.App})
	})

	mcp.AddTool(s, &mcp.Tool{
		Name:  "superleo_desktop_snapshot",
		Title: "Snapshot a desktop app's accessibility tree",
		Description: "Read a desktop app's window as its accessibility tree: every element you can act on has a ref like @s8f3k2p9:e5. " +
			"Use the app name as superleo_desktop_windows shows it. For a big app take skeleton=true first, then root on one region. " +
			"Refs go stale when the window changes: snapshot again after acting to check what happened.",
		Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true},
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in desktopSnapshotIn) (*mcp.CallToolResult, any, error) {
		return app.mcpDesktopCall(ctx, "snapshot", map[string]any{
			"app": in.App, "window_id": in.WindowID, "root": in.Root, "skeleton": in.Skeleton,
		})
	})

	mcp.AddTool(s, &mcp.Tool{
		Name:        "superleo_desktop_find",
		Title:       "Find elements in a desktop app",
		Description: "Find elements in a desktop app by role, name or text, when you know what you are looking for; returns @refs like superleo_desktop_snapshot.",
		Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true},
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in desktopFindIn) (*mcp.CallToolResult, any, error) {
		return app.mcpDesktopCall(ctx, "find", map[string]any{
			"app": in.App, "role": in.Role, "name": in.Name, "text": in.Text, "exact": in.Exact,
		})
	})

	mcp.AddTool(s, &mcp.Tool{
		Name:        "superleo_desktop_get",
		Title:       "Read a desktop element property",
		Description: "Read one element: text (default), value, title, role, states or bounds.",
		Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true},
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in desktopGetIn) (*mcp.CallToolResult, any, error) {
		return app.mcpDesktopCall(ctx, "get", map[string]any{"ref": in.Ref, "property": in.Property})
	})

	mcp.AddTool(s, &mcp.Tool{
		Name:        "superleo_desktop_click",
		Title:       "Click a desktop element",
		Description: "Press an element (a button, a link, a menu item) through the accessibility API. The pointer does not move and the app does not come to the front.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in desktopRefIn) (*mcp.CallToolResult, any, error) {
		return app.mcpDesktopCall(ctx, "click", map[string]any{"ref": in.Ref})
	})

	mcp.AddTool(s, &mcp.Tool{
		Name:        "superleo_desktop_type",
		Title:       "Type text into a desktop element",
		Description: "Insert text into a text field or text area at its @ref.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in desktopTypeIn) (*mcp.CallToolResult, any, error) {
		return app.mcpDesktopCall(ctx, "type", map[string]any{"ref": in.Ref, "text": in.Text})
	})

	mcp.AddTool(s, &mcp.Tool{
		Name:        "superleo_desktop_set_value",
		Title:       "Set a desktop element's value",
		Description: "Replace an element's value outright (a text field's whole text, a slider's position).",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in desktopSetValueIn) (*mcp.CallToolResult, any, error) {
		return app.mcpDesktopCall(ctx, "set_value", map[string]any{"ref": in.Ref, "value": in.Value})
	})

	mcp.AddTool(s, &mcp.Tool{
		Name:        "superleo_desktop_select",
		Title:       "Select an option in a desktop list or menu",
		Description: "Choose an option in a list or a pop-up menu.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in desktopSelectIn) (*mcp.CallToolResult, any, error) {
		return app.mcpDesktopCall(ctx, "select", map[string]any{"ref": in.Ref, "value": in.Value})
	})

	mcp.AddTool(s, &mcp.Tool{
		Name:        "superleo_desktop_toggle",
		Title:       "Toggle a desktop checkbox or switch",
		Description: "Flip a checkbox or a switch. Read its state with superleo_desktop_get first: toggling twice undoes it.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in desktopRefIn) (*mcp.CallToolResult, any, error) {
		return app.mcpDesktopCall(ctx, "toggle", map[string]any{"ref": in.Ref})
	})

	mcp.AddTool(s, &mcp.Tool{
		Name:        "superleo_desktop_scroll",
		Title:       "Scroll a desktop element",
		Description: "Scroll an element (a list, a scroll area).",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in desktopScrollIn) (*mcp.CallToolResult, any, error) {
		return app.mcpDesktopCall(ctx, "scroll", map[string]any{
			"ref": in.Ref, "direction": in.Direction, "amount": in.Amount,
		})
	})

	mcp.AddTool(s, &mcp.Tool{
		Name:        "superleo_desktop_press",
		Title:       "Send a key combo to a desktop app",
		Description: "Send a key combo to an app without bringing it forward: return, escape, tab, cmd+f, shift+tab… Combos that quit an app or close a window are refused.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in desktopPressIn) (*mcp.CallToolResult, any, error) {
		return app.mcpDesktopCall(ctx, "press", map[string]any{"app": in.App, "combo": in.Combo})
	})

	mcp.AddTool(s, &mcp.Tool{
		Name:        "superleo_desktop_launch",
		Title:       "Launch or attach to a desktop app",
		Description: "Start a desktop app, or attach to it if it is running, without bringing it to the front.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in desktopLaunchIn) (*mcp.CallToolResult, any, error) {
		return app.mcpDesktopCall(ctx, "launch", map[string]any{"app": in.App})
	})
}
