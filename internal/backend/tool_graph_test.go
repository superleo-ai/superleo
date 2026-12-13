package backend

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/liliang-cn/agent-go/v3/pkg/agent"
	"github.com/liliang-cn/agent-go/v3/pkg/domain"
	"github.com/liliang-cn/cortexdb/v2/pkg/cortexdb"
)

// fakeCatalogue is a tool list with no agent behind it.
type fakeCatalogue struct {
	order []string
	defs  map[string]domain.ToolDefinition
	meta  map[string]agent.ToolMetadata
	cat   map[string]string
}

func (c fakeCatalogue) Names() []string { return append([]string(nil), c.order...) }

func (c fakeCatalogue) DefinitionOf(name string) (domain.ToolDefinition, bool) {
	d, ok := c.defs[name]
	return d, ok
}

func (c fakeCatalogue) MetadataOf(name string) agent.ToolMetadata { return c.meta[name] }

func (c fakeCatalogue) CategoryOf(name string) string { return c.cat[name] }

func toolDef(name, desc string, params map[string]any) domain.ToolDefinition {
	return domain.ToolDefinition{Type: "function", Function: domain.ToolFunction{
		Name: name, Description: desc, Parameters: params,
	}}
}

func TestTheToolGraphKeepsACapabilityForEachTool(t *testing.T) {
	ctx := context.Background()
	db, err := cortexdb.Open(cortexdb.DefaultConfig(filepath.Join(t.TempDir(), "cortex.db")))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })

	params := map[string]any{
		"type": "object",
		"properties": map[string]any{
			"q": map[string]any{"type": "string"},
		},
	}
	cat := fakeCatalogue{
		order: []string{"mcp_noted_list_events", "knowledge_save", "bash", "记一下", "broken"},
		defs: map[string]domain.ToolDefinition{
			"mcp_noted_list_events": toolDef("mcp_noted_list_events", "What is on the calendar.", params),
			"knowledge_save":        toolDef("knowledge_save", "Remember a fact.", params),
			"bash":                  toolDef("bash", "Run a command.", params),
			"记一下":                   toolDef("记一下", "A name the registry refuses.", params),
			"broken":                toolDef("broken", "Not a schema.", map[string]any{"type": "object", "properties": "nope"}),
		},
		meta: map[string]agent.ToolMetadata{
			"mcp_noted_list_events": {ReadOnly: true, ConcurrencySafe: true},
			"bash":                  {Destructive: true},
		},
		cat: map[string]string{"mcp_noted_list_events": agent.CategoryMCP},
	}

	stats, err := projectToolGraph(ctx, cat, localToolGraph{db})
	if err != nil {
		t.Fatal(err)
	}
	if stats.added != 3 || stats.skipped != 2 || stats.failed != 0 {
		t.Fatalf("stats = %+v, want 3 added, 2 skipped, none failed", stats)
	}

	saved, err := db.GetWorkflowTool(ctx, "mcp_noted_list_events")
	if err != nil {
		t.Fatal(err)
	}
	if saved.Version != 1 || saved.Effect != cortexdb.WorkflowEffectRead || saved.Cluster != "noted" {
		t.Fatalf("list_events = %+v", saved)
	}
	know, err := db.GetWorkflowTool(ctx, "knowledge_save")
	if err != nil {
		t.Fatal(err)
	}
	if know.Kind != cortexdb.WorkflowToolGraphWrite || know.Effect != cortexdb.WorkflowEffectWrite {
		t.Fatalf("knowledge_save = %+v", know)
	}
	shell, err := db.GetWorkflowTool(ctx, "bash")
	if err != nil {
		t.Fatal(err)
	}
	if shell.Effect != cortexdb.WorkflowEffectExternal || !shell.RequiresApproval {
		t.Fatalf("bash = %+v", shell)
	}

	found, err := db.DiscoverCapabilities(ctx, cortexdb.CapabilityDiscoverRequest{Cluster: "noted"})
	if err != nil {
		t.Fatal(err)
	}
	if len(found.Capabilities) != 1 || found.Capabilities[0].Name != "mcp_noted_list_events" {
		t.Fatalf("noted cluster = %+v", found.Capabilities)
	}

	// The same catalogue again is not a new version of every tool.
	again, err := projectToolGraph(ctx, cat, localToolGraph{db})
	if err != nil {
		t.Fatal(err)
	}
	if again.added != 0 || again.unchanged != 3 {
		t.Fatalf("second pass = %+v, want nothing new", again)
	}
	saved, err = db.GetWorkflowTool(ctx, "mcp_noted_list_events")
	if err != nil {
		t.Fatal(err)
	}
	if saved.Version != 1 {
		t.Fatalf("version = %d, want 1", saved.Version)
	}

	// A changed contract is a new version, and the graph follows it.
	cat.defs["mcp_noted_list_events"] = toolDef("mcp_noted_list_events", "What is on tomorrow.", params)
	third, err := projectToolGraph(ctx, cat, localToolGraph{db})
	if err != nil {
		t.Fatal(err)
	}
	if third.added != 1 || third.unchanged != 2 {
		t.Fatalf("third pass = %+v, want the one changed tool", third)
	}
	saved, err = db.GetWorkflowTool(ctx, "mcp_noted_list_events")
	if err != nil {
		t.Fatal(err)
	}
	if saved.Version != 2 || saved.Description != "What is on tomorrow." {
		t.Fatalf("updated list_events = %+v", saved)
	}
}
