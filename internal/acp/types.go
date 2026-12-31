package acp

import (
	"encoding/json"
	"strings"
)

// ProtocolVersion is the ACP JSON-RPC protocol version negotiated during initialize.
const ProtocolVersion = 1

// HTTPHeader is one name/value header pair on an HTTP MCP server entry.
type HTTPHeader struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}

// EnvVar is one name/value environment variable on a stdio MCP server entry.
type EnvVar struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}

// MCPServer describes one MCP server passed to session/new or session/load.
// HTTP servers set Type="http" and URL; stdio servers set Command and Args.
// MarshalJSON emits the exact ACP tagged/untagged variant fields so strict
// schema validators (like Rust's serde untagged McpServer) always receive
// required empty arrays (`headers: []`, `args: []`, `env: []`) instead of
// omitted or null fields.
type MCPServer struct {
	Type    string       `json:"type,omitempty"`
	Name    string       `json:"name"`
	URL     string       `json:"url,omitempty"`
	Headers []HTTPHeader `json:"headers,omitempty"`
	Command string       `json:"command,omitempty"`
	Args    []string     `json:"args,omitempty"`
	Env     []EnvVar     `json:"env,omitempty"`
}

// MarshalJSON encodes MCPServer as either an HTTP/SSE variant (requiring
// headers) or a stdio variant (requiring args and env).
func (s MCPServer) MarshalJSON() ([]byte, error) {
	if s.Type == "http" || s.Type == "sse" || strings.TrimSpace(s.URL) != "" {
		t := s.Type
		if t == "" {
			t = "http"
		}
		headers := s.Headers
		if headers == nil {
			headers = []HTTPHeader{}
		}
		return json.Marshal(struct {
			Type    string       `json:"type"`
			Name    string       `json:"name"`
			URL     string       `json:"url"`
			Headers []HTTPHeader `json:"headers"`
		}{
			Type:    t,
			Name:    s.Name,
			URL:     s.URL,
			Headers: headers,
		})
	}
	args := s.Args
	if args == nil {
		args = []string{}
	}
	env := s.Env
	if env == nil {
		env = []EnvVar{}
	}
	return json.Marshal(struct {
		Name    string   `json:"name"`
		Command string   `json:"command"`
		Args    []string `json:"args"`
		Env     []EnvVar `json:"env"`
	}{
		Name:    s.Name,
		Command: s.Command,
		Args:    args,
		Env:     env,
	})
}

// AuthMethod is one way the agent can be signed in, as initialize lists it.
type AuthMethod struct {
	ID string `json:"id"`
}

// AgentInfo identifies the ACP server implementation.
type AgentInfo struct {
	Name    string `json:"name"`
	Version string `json:"version"`
}

// InitializeResult is the response to initialize.
type InitializeResult struct {
	ProtocolVersion   int            `json:"protocolVersion"`
	AgentInfo         AgentInfo      `json:"agentInfo"`
	AuthMethods       []AuthMethod   `json:"authMethods,omitempty"`
	AgentCapabilities map[string]any `json:"agentCapabilities"`
}

// NewSessionParams are the inputs to session/new.
type NewSessionParams struct {
	Cwd                string
	MCPServers         []MCPServer
	AppendSystemPrompt string
	// Meta carries agent-specific _meta fields (e.g. Grok's rules and yoloMode).
	Meta map[string]any
}

// LoadSessionParams are the inputs to session/load.
type LoadSessionParams struct {
	SessionID          string
	Cwd                string
	MCPServers         []MCPServer
	AppendSystemPrompt string
	Meta               map[string]any
}

// ModelInfo describes one available model returned by session/new.
type ModelInfo struct {
	ModelID string `json:"modelId"`
	Name    string `json:"name"`
}

// ModeInfo describes one available mode returned by session/new.
type ModeInfo struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
}

// SessionResult is the response to session/new or session/load.
type SessionResult struct {
	SessionID string `json:"sessionId"`
	Models    struct {
		CurrentModelID  string      `json:"currentModelId,omitempty"`
		AvailableModels []ModelInfo `json:"availableModels,omitempty"`
	} `json:"models,omitempty"`
	Modes struct {
		CurrentModeID  string     `json:"currentModeId,omitempty"`
		AvailableModes []ModeInfo `json:"availableModes,omitempty"`
	} `json:"modes,omitempty"`
}

// PromptBlock is one content part in session/prompt (text, image, or resource).
type PromptBlock struct {
	Type     string `json:"type"`
	Text     string `json:"text,omitempty"`
	Data     string `json:"data,omitempty"`
	MimeType string `json:"mimeType,omitempty"`
	URI      string `json:"uri,omitempty"`
}

// Usage is the token accounting returned on session/prompt completion.
type Usage struct {
	InputTokens         int64 `json:"inputTokens"`
	OutputTokens        int64 `json:"outputTokens"`
	CachedReadTokens    int64 `json:"cachedReadTokens"`
	CachedWriteTokens   int64 `json:"cachedWriteTokens"`
	CacheCreationTokens int64 `json:"cacheCreationTokens"`
	ThoughtTokens       int64 `json:"thoughtTokens"`
	ReasoningTokens     int64 `json:"reasoningTokens"`
	TotalTokens         int64 `json:"totalTokens"`
}

func (u Usage) nonZero() bool {
	return u.InputTokens > 0 || u.OutputTokens > 0 || u.CachedReadTokens > 0 ||
		u.CachedWriteTokens > 0 || u.CacheCreationTokens > 0 ||
		u.ThoughtTokens > 0 || u.ReasoningTokens > 0 || u.TotalTokens > 0
}

func (u Usage) normalized() Usage {
	if u.ThoughtTokens == 0 && u.ReasoningTokens > 0 {
		u.ThoughtTokens = u.ReasoningTokens
	}
	if u.CachedWriteTokens == 0 && u.CacheCreationTokens > 0 {
		u.CachedWriteTokens = u.CacheCreationTokens
	}
	return u
}

// PromptResult is the response to session/prompt.
type PromptResult struct {
	StopReason string         `json:"stopReason"`
	Usage      Usage          `json:"usage"`
	Meta       map[string]any `json:"_meta,omitempty"`
}

// EffectiveUsage returns top-level Usage when present, otherwise extracts token
// counts from _meta.usage or top-level _meta fields (as Grok ACP emits them).
func (r PromptResult) EffectiveUsage() Usage {
	if r.Usage.nonZero() {
		return r.Usage.normalized()
	}
	if len(r.Meta) == 0 {
		return Usage{}
	}
	if raw, ok := r.Meta["usage"]; ok && raw != nil {
		if b, err := json.Marshal(raw); err == nil {
			var u Usage
			if json.Unmarshal(b, &u) == nil && u.nonZero() {
				return u.normalized()
			}
		}
	}
	if b, err := json.Marshal(r.Meta); err == nil {
		var u Usage
		if json.Unmarshal(b, &u) == nil && u.nonZero() {
			return u.normalized()
		}
	}
	return Usage{}
}

// Update is the payload of a session/update notification or toolCall in a
// permission request. Content is kept as raw JSON because message chunks send
// an object {"type":"text","text":...} while tool_call_update sends an array
// of content items.
type Update struct {
	SessionUpdate string          `json:"sessionUpdate"`
	MessageID     string          `json:"messageId,omitempty"`
	ToolCallID    string          `json:"toolCallId,omitempty"`
	Name          string          `json:"name,omitempty"`
	Title         string          `json:"title,omitempty"`
	Kind          string          `json:"kind,omitempty"`
	Status        string          `json:"status,omitempty"`
	Args          map[string]any  `json:"args,omitempty"`
	RawInput      map[string]any  `json:"rawInput,omitempty"`
	RawOutput     map[string]any  `json:"rawOutput,omitempty"`
	Content       json.RawMessage `json:"content,omitempty"`
	Meta          map[string]any  `json:"_meta,omitempty"`
}

// ToolInput returns RawInput if present, otherwise Args.
func (u Update) ToolInput() map[string]any {
	if len(u.RawInput) > 0 {
		return u.RawInput
	}
	return u.Args
}

// ToolName returns the best human/canonical tool name across ACP servers.
// Grok emits tool calls with empty Name and puts the invoked MCP tool in
// rawInput.tool_name (e.g. "hive__superleo_ping") or _meta["x.ai/tool"].name.
func (u Update) ToolName() string {
	if s := strings.TrimSpace(u.Name); s != "" {
		return s
	}
	if in := u.ToolInput(); len(in) > 0 {
		if tn, ok := in["tool_name"].(string); ok && strings.TrimSpace(tn) != "" {
			tn = strings.TrimSpace(tn)
			if strings.Contains(tn, "__") && !strings.HasPrefix(tn, "mcp__") {
				return "mcp__" + tn
			}
			return tn
		}
	}
	if len(u.RawOutput) > 0 {
		if srv, ok := u.RawOutput["server_name"].(string); ok && strings.TrimSpace(srv) != "" {
			if tn, ok := u.RawOutput["tool_name"].(string); ok && strings.TrimSpace(tn) != "" {
				return "mcp__" + strings.TrimSpace(srv) + "__" + strings.TrimSpace(tn)
			}
		}
	}
	if xm, ok := u.Meta["x.ai/tool"].(map[string]any); ok {
		if n, ok := xm["name"].(string); ok && strings.TrimSpace(n) != "" {
			return strings.TrimSpace(n)
		}
	}
	if s := strings.TrimSpace(u.Title); s != "" {
		return s
	}
	if s := strings.TrimSpace(u.Kind); s != "" && !strings.EqualFold(s, "other") {
		return s
	}
	return "tool"
}

// ReadOnlyMeta reports whether server metadata explicitly marks the tool call
// as read-only (for example Grok's _meta["x.ai/tool"].read_only).
func (u Update) ReadOnlyMeta() (readOnly bool, ok bool) {
	if xm, exists := u.Meta["x.ai/tool"].(map[string]any); exists {
		if v, valid := xm["read_only"].(bool); valid {
			return v, true
		}
	}
	return false, false
}

// ChunkText extracts text from an agent_message_chunk or agent_thought_chunk.
func (u Update) ChunkText() string {
	if len(u.Content) == 0 {
		return ""
	}
	var block struct {
		Type string `json:"type"`
		Text string `json:"text"`
	}
	if json.Unmarshal(u.Content, &block) == nil && block.Text != "" {
		return block.Text
	}
	return ""
}

// OutputText extracts human-readable output from a completed/failed tool_call_update.
func (u Update) OutputText() string {
	if len(u.Content) > 0 {
		var items []struct {
			Type    string `json:"type"`
			Text    string `json:"text"`
			Content *struct {
				Type string `json:"type"`
				Text string `json:"text"`
			} `json:"content"`
		}
		if json.Unmarshal(u.Content, &items) == nil && len(items) > 0 {
			var parts []string
			for _, it := range items {
				if it.Content != nil && it.Content.Text != "" {
					parts = append(parts, it.Content.Text)
				} else if it.Text != "" {
					parts = append(parts, it.Text)
				}
			}
			if len(parts) > 0 {
				return strings.Join(parts, "\n")
			}
		}
	}
	if len(u.RawOutput) > 0 {
		for _, k := range []string{"output", "content", "error", "message", "text", "result"} {
			if s, ok := u.RawOutput[k].(string); ok && strings.TrimSpace(s) != "" {
				return s
			}
		}
		if outVal, ok := u.RawOutput["output"]; ok && outVal != nil {
			if s := extractNestedText(outVal); s != "" {
				return s
			}
		}
	}
	return ""
}

func extractNestedText(v any) string {
	switch t := v.(type) {
	case string:
		return strings.TrimSpace(t)
	case map[string]any:
		for _, k := range []string{"Ok", "Err", "content", "text", "message", "output", "result"} {
			if sub, ok := t[k]; ok && sub != nil {
				if s := extractNestedText(sub); s != "" {
					return s
				}
			}
		}
		if b, err := json.Marshal(t); err == nil && len(b) > 2 {
			return string(b)
		}
	case []any:
		var parts []string
		for _, it := range t {
			if s := extractNestedText(it); s != "" {
				parts = append(parts, s)
			}
		}
		return strings.Join(parts, "\n")
	}
	return ""
}

// ToolFailed reports whether a tool_call_update ended in failure.
func (u Update) ToolFailed() bool {
	if u.Status == "failed" || u.Status == "error" || u.Status == "cancelled" {
		return true
	}
	if len(u.RawOutput) > 0 {
		if code, ok := u.RawOutput["exit_code"].(float64); ok && code != 0 {
			return true
		}
		if code, ok := u.RawOutput["exitCode"].(float64); ok && code != 0 {
			return true
		}
		if isErr, ok := u.RawOutput["isError"].(bool); ok && isErr {
			return true
		}
		if outMap, ok := u.RawOutput["output"].(map[string]any); ok {
			if _, hasErr := outMap["Err"]; hasErr {
				return true
			}
		}
	}
	return false
}

// PermissionOption is one choice offered by session/request_permission.
type PermissionOption struct {
	OptionID string `json:"optionId"`
	Name     string `json:"name"`
	Kind     string `json:"kind"` // allow_once, allow_always, reject_once, reject_always
}

// PermissionRequest is the params payload of session/request_permission.
type PermissionRequest struct {
	SessionID string             `json:"sessionId"`
	ToolCall  Update             `json:"toolCall"`
	Options   []PermissionOption `json:"options"`
}

// PermissionDecision is returned by OnPermission to answer the server.
type PermissionDecision struct {
	Allow    bool
	OptionID string
	Cancel   bool
}

// PickOption chooses the matching optionId from opts for an allow or deny decision.
func PickOption(opts []PermissionOption, allow bool) string {
	want := []string{"reject_once", "reject_always", "deny"}
	if allow {
		want = []string{"allow_once", "allow_always", "allow"}
	}
	for _, k := range want {
		for _, o := range opts {
			if strings.EqualFold(o.Kind, k) || strings.EqualFold(o.OptionID, k) {
				return o.OptionID
			}
		}
	}
	if len(opts) > 0 {
		if allow {
			return opts[0].OptionID
		}
		return opts[len(opts)-1].OptionID
	}
	return ""
}
