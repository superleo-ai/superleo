package app

// Warm ACP subprocess pool + multimodal image PromptBlock builder + custom ACP
// CodingTool detection.
//
// Keeping an initialized ACP subprocess warm between turns of the same
// conversation eliminates the ~15-20s cold start (spawn + initialize +
// authenticate + session/load) on back-to-back turns.

import (
	"encoding/base64"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/liliang-cn/superleo/internal/acp"
	"github.com/liliang-cn/superleo/internal/backend"
)

const (
	acpPoolIdleTTL    = 10 * time.Minute
	acpPoolMaxEntries = 8
	acpMaxImageBytes  = 8 * 1024 * 1024
)

type acpPoolKey struct {
	Agent    string
	Session  string
	Cwd      string
	Model    string
	Ask      bool
	ReadOnly bool
	Queen    bool
}

type acpPoolEntry struct {
	key    acpPoolKey
	client *acp.Client
	last   time.Time
	timer  *time.Timer
}

type acpSessionPool struct {
	mu      sync.Mutex
	entries map[acpPoolKey]*acpPoolEntry
}

func newACPSessionPool() *acpSessionPool {
	return &acpSessionPool{entries: map[acpPoolKey]*acpPoolEntry{}}
}

func (a *App) acpSessionPool() *acpSessionPool {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.acpPool == nil {
		a.acpPool = newACPSessionPool()
	}
	return a.acpPool
}

func (a *App) closeACPPool() {
	a.mu.Lock()
	p := a.acpPool
	a.mu.Unlock()
	if p != nil {
		p.closeAll()
	}
}

// take checks out a live warm client for key, removing it from the idle pool so
// only one turn uses it at a time. Returns nil when no live warm client exists.
func (p *acpSessionPool) take(key acpPoolKey) *acp.Client {
	if p == nil || key.Session == "" {
		return nil
	}
	p.mu.Lock()
	e := p.entries[key]
	if e != nil {
		delete(p.entries, key)
		if e.timer != nil {
			e.timer.Stop()
		}
	}
	p.mu.Unlock()
	if e == nil {
		return nil
	}
	if !e.client.Alive() {
		_ = e.client.Close()
		return nil
	}
	return e.client
}

// put returns a healthy client to the idle pool with an idle eviction timer.
// If the pool is full, the oldest idle client is closed and evicted.
func (p *acpSessionPool) put(key acpPoolKey, client *acp.Client) {
	if p == nil || client == nil || key.Session == "" || !client.Alive() {
		if client != nil {
			_ = client.Close()
		}
		return
	}
	client.SetHandlers(nil, nil, nil)
	p.mu.Lock()
	if prev := p.entries[key]; prev != nil {
		if prev.timer != nil {
			prev.timer.Stop()
		}
		delete(p.entries, key)
		go prev.client.Close()
	}
	for len(p.entries) >= acpPoolMaxEntries {
		var oldestKey acpPoolKey
		var oldest *acpPoolEntry
		for k, e := range p.entries {
			if oldest == nil || e.last.Before(oldest.last) {
				oldest = e
				oldestKey = k
			}
		}
		if oldest == nil {
			break
		}
		if oldest.timer != nil {
			oldest.timer.Stop()
		}
		delete(p.entries, oldestKey)
		go oldest.client.Close()
	}
	e := &acpPoolEntry{
		key:    key,
		client: client,
		last:   time.Now(),
	}
	e.timer = time.AfterFunc(acpPoolIdleTTL, func() {
		p.evict(key, client)
	})
	p.entries[key] = e
	p.mu.Unlock()
}

func (p *acpSessionPool) evict(key acpPoolKey, client *acp.Client) {
	p.mu.Lock()
	e := p.entries[key]
	if e != nil && e.client == client {
		delete(p.entries, key)
		p.mu.Unlock()
		_ = client.Close()
		return
	}
	p.mu.Unlock()
}

func (p *acpSessionPool) closeAll() {
	p.mu.Lock()
	all := make([]*acpPoolEntry, 0, len(p.entries))
	for _, e := range p.entries {
		if e.timer != nil {
			e.timer.Stop()
		}
		all = append(all, e)
	}
	p.entries = map[acpPoolKey]*acpPoolEntry{}
	p.mu.Unlock()
	for _, e := range all {
		_ = e.client.Close()
	}
}

// isCustomACPTool reports whether a user-configured CodingTool speaks ACP over
// stdio (either explicitly via Protocol=="acp" or by command flags like `acp`
// / `--experimental-acp` / `--acp` with no `{prompt}` template).
func isCustomACPTool(t backend.CodingTool) bool {
	if strings.EqualFold(strings.TrimSpace(t.Protocol), "acp") {
		return true
	}
	cmd := strings.TrimSpace(t.Command)
	if cmd == "" || strings.Contains(cmd, "{prompt}") {
		return false
	}
	words := strings.Fields(cmd)
	for _, w := range words[1:] {
		lw := strings.ToLower(w)
		if lw == "acp" || lw == "--acp" || lw == "--experimental-acp" {
			return true
		}
	}
	return false
}

func customACPCommand(t backend.CodingTool) (string, []string) {
	words := strings.Fields(strings.TrimSpace(t.Command))
	if len(words) == 0 {
		return "", nil
	}
	return words[0], words[1:]
}

// acpPromptBlocks converts a prompt into native ACP PromptBlocks, encoding any
// attached local image paths (listed under sentImagesHeading) as native base64
// image blocks alongside the text block.
func acpPromptBlocks(prompt string) []acp.PromptBlock {
	blocks := []acp.PromptBlock{{Type: "text", Text: prompt}}
	if !strings.Contains(prompt, sentImagesHeading) {
		return blocks
	}
	lines := strings.Split(prompt, "\n")
	inHeading := false
	seen := map[string]struct{}{}
	for _, line := range lines {
		trim := strings.TrimSpace(line)
		if trim == sentImagesHeading {
			inHeading = true
			continue
		}
		if !inHeading {
			continue
		}
		if trim == "" {
			inHeading = false
			continue
		}
		p, ok := strings.CutPrefix(trim, "- ")
		if !ok {
			inHeading = false
			continue
		}
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		if _, dup := seen[p]; dup {
			continue
		}
		seen[p] = struct{}{}
		if blk, ok := encodeACPImageBlock(p); ok {
			blocks = append(blocks, blk)
		}
	}
	return blocks
}

func encodeACPImageBlock(path string) (acp.PromptBlock, bool) {
	ext := strings.ToLower(filepath.Ext(path))
	mime := ""
	switch ext {
	case ".png":
		mime = "image/png"
	case ".jpg", ".jpeg":
		mime = "image/jpeg"
	case ".webp":
		mime = "image/webp"
	case ".gif":
		mime = "image/gif"
	default:
		return acp.PromptBlock{}, false
	}
	info, err := os.Stat(path)
	if err != nil || info.IsDir() || info.Size() <= 0 || info.Size() > acpMaxImageBytes {
		return acp.PromptBlock{}, false
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return acp.PromptBlock{}, false
	}
	if detected := http.DetectContentType(raw); strings.HasPrefix(detected, "image/") {
		mime = detected
	}
	return acp.PromptBlock{
		Type:     "image",
		Data:     base64.StdEncoding.EncodeToString(raw),
		MimeType: mime,
	}, true
}
