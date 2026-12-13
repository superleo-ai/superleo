package backend

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/liliang-cn/agent-go/v3/pkg/agent"
	"github.com/liliang-cn/agent-go/v3/pkg/domain"
	"github.com/liliang-cn/cortexdb/v2/pkg/cortexdb"
	rpcv1 "github.com/liliang-cn/cortexdb/v2/pkg/rpc/v1"
	"google.golang.org/grpc/metadata"
)

// The tool graph.
//
// CortexDB keeps a capability node for every tool a workflow may call, with
// what it reads, what it writes, and which other tools it sits beside. That
// graph starts empty: registering the capability_discover tool does not put
// this process's own tools into it. This file does, into the same brain the
// agent already asks questions of — the local file, or the shared brain when
// the knowledge tools come from there.
//
// A restart must not mint a new version of every tool. Registering a name
// again always does, so a tool is written only when its contract changed.

// workflowToolName is the registry's own rule for a tool name.
var workflowToolName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$`)

// toolCatalogue is the agent's tool list. *agent.ToolRegistry is one.
type toolCatalogue interface {
	Names() []string
	DefinitionOf(name string) (domain.ToolDefinition, bool)
	MetadataOf(name string) agent.ToolMetadata
	CategoryOf(name string) string
}

// toolGraph is where a tool's contract is written. The local database and the
// shared brain's gRPC both speak it.
type toolGraph interface {
	list(ctx context.Context) (map[string]cortexdb.WorkflowTool, error)
	register(ctx context.Context, tool cortexdb.WorkflowTool) error
}

type toolGraphStats struct {
	added, unchanged, skipped, failed int
}

type localToolGraph struct{ db *cortexdb.DB }

func (g localToolGraph) list(ctx context.Context) (map[string]cortexdb.WorkflowTool, error) {
	tools, err := g.db.ListWorkflowTools(ctx)
	if err != nil {
		return nil, err
	}
	return indexWorkflowTools(tools), nil
}

func (g localToolGraph) register(ctx context.Context, tool cortexdb.WorkflowTool) error {
	_, err := g.db.RegisterWorkflowTool(ctx, tool)
	return err
}

type remoteToolGraph struct{ mem *readThroughMemoryStore }

func (g remoteToolGraph) list(ctx context.Context) (map[string]cortexdb.WorkflowTool, error) {
	raw, err := g.mem.callBrainTool(ctx, "workflow_tools_list", map[string]any{})
	if err != nil {
		return nil, err
	}
	var resp cortexdb.WorkflowToolsListResponse
	if err := json.Unmarshal([]byte(raw), &resp); err != nil {
		return nil, err
	}
	return indexWorkflowTools(resp.Tools), nil
}

func (g remoteToolGraph) register(ctx context.Context, tool cortexdb.WorkflowTool) error {
	_, err := g.mem.callBrainTool(ctx, "workflow_tool_register", tool)
	return err
}

func indexWorkflowTools(tools []cortexdb.WorkflowTool) map[string]cortexdb.WorkflowTool {
	out := make(map[string]cortexdb.WorkflowTool, len(tools))
	for _, tool := range tools {
		out[tool.Name] = tool
	}
	return out
}

// callBrainTool runs one CortexDB tool over the shared brain's connection.
// The memory store attaches the bearer itself; this connection does not.
func (s *readThroughMemoryStore) callBrainTool(ctx context.Context, name string, args any) (string, error) {
	if s == nil || s.conn == nil {
		return "", errToolGraphNoBrain
	}
	body, err := json.Marshal(args)
	if err != nil {
		return "", err
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	if s.token != "" {
		ctx = metadata.AppendToOutgoingContext(ctx, "authorization", "Bearer "+s.token)
	}
	resp, err := rpcv1.NewToolsServiceClient(s.conn).CallTool(ctx, &rpcv1.CallToolRequest{
		Name: name, ArgsJson: string(body),
	})
	if err != nil {
		return "", err
	}
	return resp.GetResultJson(), nil
}

// startToolGraph projects the agent's tools until the service closes. Tools
// that appear later — an MCP server finishes connecting — are picked up on
// the next pass. Nothing is written when the catalogue has not changed.
func (s *Service) startToolGraph(local *cortexdb.DB, remote *readThroughMemoryStore, sharedMCP []string) {
	if s == nil || s.svc == nil || s.svc.GetToolRegistry() == nil {
		return
	}
	var g toolGraph
	switch {
	case len(sharedMCP) > 0 && remote != nil:
		g = remoteToolGraph{remote}
	case local != nil:
		g = localToolGraph{local}
	default:
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	s.toolGraphCancel = cancel
	s.toolGraphDone = done
	reg := s.svc.GetToolRegistry()
	go func() {
		defer close(done)
		s.watchToolGraph(ctx, reg, g)
	}()
}

// stopToolGraph ends the projection and waits for the write it was in the
// middle of, so Close does not pull the database out from under it.
func (s *Service) stopToolGraph() {
	if s == nil || s.toolGraphCancel == nil {
		return
	}
	s.toolGraphCancel()
	s.toolGraphCancel = nil
	if s.toolGraphDone == nil {
		return
	}
	select {
	case <-s.toolGraphDone:
	case <-time.After(2 * time.Second):
	}
}

func (s *Service) watchToolGraph(ctx context.Context, cat toolCatalogue, g toolGraph) {
	tick := time.NewTicker(3 * time.Second)
	defer tick.Stop()
	seen := ""
	for {
		key := catalogueKey(cat)
		if key != seen {
			stats, err := projectToolGraph(ctx, cat, g)
			switch {
			case ctx.Err() != nil:
				return
			case err != nil && toolGraphUnavailable(err):
				slog.Warn("tool graph skipped", "error", err)
				return
			case err != nil:
				slog.Warn("tool graph not updated", "error", err)
			default:
				// A tool that failed for a reason other than its schema is
				// tried again on the next pass. A settled catalogue is not.
				if stats.failed == 0 {
					seen = key
				}
				if stats.added > 0 {
					slog.Info("tool graph updated", "added", stats.added, "unchanged", stats.unchanged)
				}
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

// toolGraphUnavailable reports that this brain has no tool registry to write
// to, which retrying will not change. A brain that is merely down is not
// this: the next pass tries again.
func toolGraphUnavailable(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "unknown tool") || strings.Contains(msg, "unimplemented")
}

func catalogueKey(cat toolCatalogue) string {
	names := cat.Names()
	sort.Strings(names)
	return strings.Join(names, "\n")
}

// projectToolGraph writes every tool whose contract is not already the latest
// version in the registry. A name the registry refuses is skipped.
func projectToolGraph(ctx context.Context, cat toolCatalogue, g toolGraph) (toolGraphStats, error) {
	have, err := g.list(ctx)
	if err != nil {
		return toolGraphStats{}, err
	}
	var stats toolGraphStats
	for _, name := range cat.Names() {
		def, ok := cat.DefinitionOf(name)
		if !ok {
			stats.skipped++
			continue
		}
		tool, ok := workflowToolOf(name, cat.CategoryOf(name), def, cat.MetadataOf(name))
		if !ok {
			stats.skipped++
			continue
		}
		if prev, ok := have[name]; ok && toolStamp(prev) == toolStamp(tool) {
			stats.unchanged++
			continue
		}
		if err := g.register(ctx, tool); err != nil {
			// A schema the registry refuses will not start passing. Count it
			// with the names we skipped, so the pass can settle.
			if strings.Contains(err.Error(), "input schema") {
				stats.skipped++
				continue
			}
			stats.failed++
			if stats.failed == 1 {
				slog.Warn("tool graph: a tool was not registered", "tool", name, "error", err)
			}
			continue
		}
		stats.added++
	}
	return stats, nil
}

// workflowToolOf is the contract the capability graph stores for one tool.
// The bool is false when the name is not one the registry accepts.
func workflowToolOf(name, category string, def domain.ToolDefinition, meta agent.ToolMetadata) (cortexdb.WorkflowTool, bool) {
	name = strings.TrimSpace(name)
	if !workflowToolName.MatchString(name) {
		return cortexdb.WorkflowTool{}, false
	}
	schema := map[string]any{"type": "object"}
	if len(def.Function.Parameters) > 0 {
		schema = make(map[string]any, len(def.Function.Parameters))
		for k, v := range def.Function.Parameters {
			schema[k] = v
		}
	}
	kind, effect, approval := classifyTool(name, meta)
	return cortexdb.WorkflowTool{
		Name:             name,
		Kind:             kind,
		Description:      strings.TrimSpace(def.Function.Description),
		InputSchema:      schema,
		Effect:           effect,
		Cluster:          toolCluster(name, category),
		RequiresApproval: approval,
	}, true
}

// classifyTool maps the agent's own metadata onto the registry's kind and
// effect. A read stays a read even when its name also matches a writer: the
// metadata is what the runtime actually enforces.
func classifyTool(name string, meta agent.ToolMetadata) (kind, effect string, approval bool) {
	if meta.ReadOnly {
		return cortexdb.WorkflowToolAPI, cortexdb.WorkflowEffectRead, false
	}
	if graphWriteTool(name) {
		return cortexdb.WorkflowToolGraphWrite, cortexdb.WorkflowEffectWrite, meta.Destructive
	}
	if meta.Destructive {
		return cortexdb.WorkflowToolAPI, cortexdb.WorkflowEffectExternal, true
	}
	return cortexdb.WorkflowToolAPI, cortexdb.WorkflowEffectWrite, false
}

// graphWriteTool reports a tool whose effect is a write to a knowledge graph,
// as opposed to a file, a shell, or someone else's service.
func graphWriteTool(name string) bool {
	switch toolBaseName(name) {
	case "knowledge_save", "knowledge_update", "knowledge_delete",
		"knowledge_graph_upsert", "knowledge_graph_delete", "knowledge_graph_import",
		"memory_save", "memory_update", "memory_delete",
		"upsert_entities", "upsert_relations", "delete_entities",
		"ontology_save", "ontology_delete", "ontology_action_apply",
		"side_graph_write", "side_graph_drop",
		"importflow_run", "connector_run",
		"ingest_document":
		return true
	default:
		return false
	}
}

// toolBaseName is the tool's own name. An MCP tool is mcp_<server>_<tool>;
// the server is one token, which is how agent-go builds the name.
func toolBaseName(name string) string {
	rest, ok := strings.CutPrefix(name, "mcp_")
	if !ok {
		return name
	}
	_, tool, ok := strings.Cut(rest, "_")
	if !ok || tool == "" {
		return name
	}
	return tool
}

// toolCluster is the MCP server a tool came from, so capability_discover can
// group one server's tools. A tool of this process has no cluster.
func toolCluster(name, category string) string {
	if category != agent.CategoryMCP && !strings.HasPrefix(name, "mcp_") {
		return ""
	}
	rest, ok := strings.CutPrefix(name, "mcp_")
	if !ok {
		return ""
	}
	server, _, ok := strings.Cut(rest, "_")
	if !ok || !workflowToolName.MatchString(server) {
		return ""
	}
	return server
}

// toolStamp is the part of a contract a restart compares. Version and the
// time it was written are left out, and both sides pass through JSON so an
// integer and the float64 it comes back as still compare equal.
func toolStamp(t cortexdb.WorkflowTool) string {
	payload := map[string]any{
		"kind":              t.Kind,
		"description":       t.Description,
		"effect":            t.Effect,
		"cluster":           t.Cluster,
		"requires_approval": t.RequiresApproval,
		"input_schema":      t.InputSchema,
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return ""
	}
	var plain any
	if err := json.Unmarshal(raw, &plain); err != nil {
		return string(raw)
	}
	raw, err = json.Marshal(plain)
	if err != nil {
		return ""
	}
	return string(raw)
}

// errToolGraphNoBrain is a brain that was never dialled.
var errToolGraphNoBrain = errors.New("tool graph: the shared brain is not connected")
