package debate

import (
	"context"
	"encoding/json"
	"os"
	"sort"
	"sync"
	"time"
)

const MaxKept = 100

// Store persists debates and implement-review tracks to a JSON file and tracks
// active cancellation functions.
type Store struct {
	Mu      sync.Mutex
	Debates map[string]*Debate
	Reviews map[string]*ImplementReview
	Cancels map[string]context.CancelFunc
	path    func() string
}

type filePayload struct {
	Debates []*Debate          `json:"debates"`
	Reviews []*ImplementReview `json:"reviews"`
}

// NewStore creates a store backed by pathFn and loads any existing state,
// marking previously running debates/reviews as cancelled.
func NewStore(pathFn func() string) *Store {
	s := &Store{
		Debates: map[string]*Debate{},
		Reviews: map[string]*ImplementReview{},
		Cancels: map[string]context.CancelFunc{},
		path:    pathFn,
	}
	s.Load()
	return s
}

// Load reads persisted debates and reviews from disk.
func (s *Store) Load() {
	if s.path == nil {
		return
	}
	raw, err := os.ReadFile(s.path())
	if err != nil {
		return
	}
	var f filePayload
	if json.Unmarshal(raw, &f) != nil {
		return
	}
	now := time.Now()
	const gone = "SuperLeo stopped while this was running"
	for _, d := range f.Debates {
		if d.State == "running" {
			d.State, d.Error, d.Ended = "cancelled", gone, &now
			for i := range d.Steps {
				if d.Steps[i].State == "running" || d.Steps[i].State == "pending" {
					d.Steps[i].State = "cancelled"
				}
			}
		}
		s.Debates[d.ID] = d
	}
	for _, r := range f.Reviews {
		if r.State == "running" {
			r.State, r.Error, r.Ended = "cancelled", gone, &now
			for i := range r.Steps {
				if r.Steps[i].State == "running" {
					r.Steps[i].State = "cancelled"
				}
			}
		}
		s.Reviews[r.ID] = r
	}
}

// SaveLocked writes the newest debates and tracks atomically. Caller must hold s.Mu.
func (s *Store) SaveLocked() {
	if s.path == nil {
		return
	}
	var f filePayload
	for _, d := range s.Debates {
		f.Debates = append(f.Debates, d)
	}
	for _, r := range s.Reviews {
		f.Reviews = append(f.Reviews, r)
	}
	sort.Slice(f.Debates, func(i, j int) bool { return f.Debates[i].Started.After(f.Debates[j].Started) })
	sort.Slice(f.Reviews, func(i, j int) bool { return f.Reviews[i].Started.After(f.Reviews[j].Started) })
	if len(f.Debates) > MaxKept {
		for _, d := range f.Debates[MaxKept:] {
			delete(s.Debates, d.ID)
		}
		f.Debates = f.Debates[:MaxKept]
	}
	if len(f.Reviews) > MaxKept {
		for _, r := range f.Reviews[MaxKept:] {
			delete(s.Reviews, r.ID)
		}
		f.Reviews = f.Reviews[:MaxKept]
	}
	raw, err := json.Marshal(f)
	if err != nil {
		return
	}
	p := s.path()
	tmp := p + ".tmp"
	if os.WriteFile(tmp, raw, 0o600) == nil {
		_ = os.Rename(tmp, p)
	}
}
