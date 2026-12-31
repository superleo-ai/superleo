package app

// Implement, then have the other agent review it: Wails adapter and CLI
// orchestration over internal/debate.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/liliang-cn/superleo/internal/backend"
	"github.com/liliang-cn/superleo/internal/debate"
)

type (
	ReviewFinding          = debate.ReviewFinding
	DiffStat               = debate.DiffStat
	ReviewStep             = debate.ReviewStep
	ImplementReview        = debate.ImplementReview
	ImplementReviewRequest = debate.ImplementReviewRequest
)

func (a *App) reviewOtherAgent(implementer string) string {
	// Prefer a different locally installed CLI rather than hardcoding claude/codex.
	candidates := []string{"codex", "agy", "grok", "claude", "pi", "opencode", "gemini"}
	for _, c := range candidates {
		if c == implementer {
			continue
		}
		if a.stepRun != nil {
			if implementer == "codex" {
				return "claude"
			}
			return "codex"
		}
		if _, err := a.validateLocalCLI(c); err == nil {
			return c
		}
	}
	if implementer == "codex" {
		return "claude"
	}
	return "codex"
}

// StartImplementReview starts a track in the background.
func (a *App) StartImplementReview(req ImplementReviewRequest) (ImplementReview, error) {
	req.Prompt = strings.TrimSpace(req.Prompt)
	req.Implementer = strings.TrimSpace(req.Implementer)
	req.Reviewer = strings.TrimSpace(req.Reviewer)
	if req.Cycles < 0 {
		req.Cycles = 2
	}
	if req.Cycles > 3 {
		req.Cycles = 3
	}
	var from *CLIRun
	if req.FromRun != "" {
		r, err := a.CLIRunDetail(req.FromRun)
		if err != nil {
			return ImplementReview{}, err
		}
		// A review covers the whole conversation: from where its first run
		// began, with what its newest turn reported.
		cs := a.cliStore()
		cs.mu.Lock()
		var oldest, newest *CLIRun
		for _, x := range cs.runs {
			if x.Thread != r.Thread {
				continue
			}
			if oldest == nil || x.Started.Before(oldest.Started) {
				oldest = x
			}
			if newest == nil || x.Started.After(newest.Started) {
				newest = x
			}
		}
		if oldest != nil {
			r.Base, r.Summary, r.State = oldest.Base, newest.Summary, newest.State
		}
		cs.mu.Unlock()
		if r.State == "running" {
			return ImplementReview{}, errors.New("that run is still going")
		}
		from = &r
		if req.Cwd == "" {
			req.Cwd = r.Cwd
		}
		if req.Implementer == "" {
			req.Implementer = r.Agent
		}
		if req.Prompt == "" {
			req.Prompt = r.Prompt
		}
	}
	if req.Implementer == "" {
		req.Implementer = "claude"
	}
	if req.Reviewer == "" {
		req.Reviewer = a.reviewOtherAgent(req.Implementer)
	}
	if from == nil && req.Prompt == "" {
		return ImplementReview{}, errors.New("there is nothing to implement")
	}
	for _, ag := range []string{req.Implementer, req.Reviewer} {
		if _, _, ok := splitRemoteCLI(ag); ok {
			return ImplementReview{}, fmt.Errorf("%s: a review runs on this machine's CLIs", ag)
		}
		if a.stepRun == nil {
			if _, err := a.validateLocalCLI(ag); err != nil {
				return ImplementReview{}, err
			}
		}
	}
	dir, err := a.reviewCwd(req.Cwd, req.Implementer)
	if err != nil {
		return ImplementReview{}, err
	}
	rv := &ImplementReview{ID: uuid.NewString(), Cwd: dir, Prompt: req.Prompt, Implementer: req.Implementer,
		Reviewer: req.Reviewer, Cycles: req.Cycles, Debate: req.Debate, FromRun: req.FromRun,
		State: "running", Started: time.Now(), Steps: []ReviewStep{}}
	if from != nil {
		rv.BaseHead = from.Base
	}
	s := a.debateStoreOf()
	ctx, cancel := context.WithCancel(context.Background())
	s.Mu.Lock()
	s.Reviews[rv.ID] = rv
	s.Cancels[rv.ID] = cancel
	if d := s.Debates[req.Debate]; d != nil {
		d.Reviews = append(d.Reviews, rv.ID)
	}
	out := *rv
	if d := s.Debates[req.Debate]; d != nil {
		s.SaveLocked()
	}
	s.Mu.Unlock()
	a.pushReview(rv)
	if req.Debate != "" {
		a.pushDebateID(req.Debate)
	}
	go a.runReview(ctx, rv, from)
	return out, nil
}

func (a *App) reviewCwd(cwd, agent string) (string, error) {
	var ext backend.ExternalAgents
	if a.stepRun == nil {
		var err error
		if ext, err = a.validateLocalCLI(agent); err != nil {
			return "", err
		}
	}
	return a.cliCwd(cwd, ext.Roots)
}

// ImplementReviews lists tracks newest first.
func (a *App) ImplementReviews() []ImplementReview {
	s := a.debateStoreOf()
	s.Mu.Lock()
	defer s.Mu.Unlock()
	out := []ImplementReview{}
	for _, r := range s.Reviews {
		c := *r
		c.Steps = nil
		out = append(out, c)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Started.After(out[j].Started) })
	return out
}

// ImplementReviewDetail is one track with its steps.
func (a *App) ImplementReviewDetail(id string) (ImplementReview, error) {
	s := a.debateStoreOf()
	s.Mu.Lock()
	defer s.Mu.Unlock()
	r := s.Reviews[id]
	if r == nil {
		return ImplementReview{}, fmt.Errorf("no review %s", id)
	}
	return debate.CopyReview(r), nil
}

// CancelImplementReview stops a track and the run it is on.
func (a *App) CancelImplementReview(id string) string {
	s := a.debateStoreOf()
	s.Mu.Lock()
	cancel := s.Cancels[id]
	s.Mu.Unlock()
	if cancel == nil {
		return "that review is not running"
	}
	cancel()
	return "ok"
}

// ImplementReviewDiff is the change the last review read: base -> head.
func (a *App) ImplementReviewDiff(id string) (string, error) {
	rv, err := a.ImplementReviewDetail(id)
	if err != nil {
		return "", err
	}
	head := rv.Head
	if rv.Base == "" {
		return "", errors.New("no base was recorded for this review")
	}
	if head == "" {
		if head, err = debate.GitSnapshot(rv.Cwd); err != nil {
			return "", err
		}
	}
	text, _, err := debate.GitChange(rv.Cwd, rv.Base, head)
	return text, err
}

// mutateReview changes a track under the lock and pushes it to the pages.
func (a *App) mutateReview(rv *ImplementReview, f func(*ImplementReview)) {
	s := a.debateStoreOf()
	s.Mu.Lock()
	f(rv)
	s.SaveLocked()
	s.Mu.Unlock()
	a.pushReview(rv)
}

func (a *App) pushReview(rv *ImplementReview) {
	s := a.debateStoreOf()
	s.Mu.Lock()
	raw, _ := json.Marshal(rv)
	s.Mu.Unlock()
	var m map[string]any
	if json.Unmarshal(raw, &m) == nil {
		a.emit("review:update", m)
	}
}

// beginStep adds a running step and returns its index.
func (a *App) beginReviewStep(rv *ImplementReview, kind string, cycle int, agent string) int {
	var i int
	a.mutateReview(rv, func(r *ImplementReview) {
		r.Steps = append(r.Steps, ReviewStep{ID: uuid.NewString(), Kind: kind, Cycle: cycle, Agent: agent, State: "running", Started: time.Now()})
		i = len(r.Steps) - 1
	})
	return i
}

func (a *App) endReviewStep(rv *ImplementReview, i int, out stepOut, err error, extra func(*ReviewStep)) {
	a.mutateReview(rv, func(r *ImplementReview) {
		st := &r.Steps[i]
		now := time.Now()
		st.Ended = &now
		st.Run = firstNonEmpty(out.Run.ID, st.Run)
		st.In, st.Out, st.CostUSD = out.Run.In, out.Run.Out, out.Run.CostUSD
		st.Text = out.Answer
		switch {
		case err != nil && errors.Is(err, context.Canceled):
			st.State, st.Error = "cancelled", "stopped"
		case err != nil:
			st.State, st.Error = "failed", err.Error()
		case out.Run.State == "cancelled":
			st.State, st.Error = "cancelled", firstNonEmpty(out.Run.Error, "stopped")
		case out.Run.State == "failed":
			st.State, st.Error = "failed", firstNonEmpty(out.Run.Error, "it failed")
		default:
			st.State = "done"
		}
		if extra != nil && st.State == "done" {
			extra(st)
		}
	})
}

func (a *App) finishReview(rv *ImplementReview, state, msg string) {
	a.mutateReview(rv, func(r *ImplementReview) {
		now := time.Now()
		r.Ended, r.State, r.Error = &now, state, msg
	})
	s := a.debateStoreOf()
	s.Mu.Lock()
	if c := s.Cancels[rv.ID]; c != nil {
		c()
	}
	delete(s.Cancels, rv.ID)
	s.Mu.Unlock()
}

func (a *App) onStartStep(rv *ImplementReview, i int) func(CLIRun) {
	return func(r CLIRun) {
		a.mutateReview(rv, func(x *ImplementReview) { x.Steps[i].Run = r.ID })
	}
}

// runReview is the track itself.
func (a *App) runReview(ctx context.Context, rv *ImplementReview, from *CLIRun) {
	// Where the implementer's session is, to send fixes to: its first run,
	// or the finished run being reviewed.
	implRun := ""
	implAnswer := ""
	if from != nil {
		implRun = from.ID
		implAnswer = firstNonEmpty(from.Summary, a.lastAnswer(from.ID))
	} else {
		base, err := debate.GitSnapshot(rv.Cwd)
		if err != nil {
			a.finishReview(rv, "failed", "could not record the base: "+err.Error())
			return
		}
		a.mutateReview(rv, func(r *ImplementReview) { r.Base, r.BaseHead = base, debate.GitHead(r.Cwd) })
		i := a.beginReviewStep(rv, "implement", 0, rv.Implementer)
		out, err := a.runStepOf(ctx, stepReq{Agent: rv.Implementer, Cwd: rv.Cwd, Prompt: rv.Prompt, Origin: "review",
			OnStart: a.onStartStep(rv, i)})
		a.endReviewStep(rv, i, out, err, nil)
		if ctx.Err() != nil {
			a.finishReview(rv, "cancelled", "stopped")
			return
		}
		if st := a.reviewStepAt(rv, i); st.State != "done" {
			a.finishReview(rv, "failed", "the implementation did not finish: "+st.Error)
			return
		}
		implRun, implAnswer = out.Run.ID, out.Answer
	}
	if rv.Base == "" {
		// Review of a finished run: from the commit it began at, or HEAD.
		baseHead := rv.BaseHead
		if baseHead == "" {
			baseHead = debate.GitHead(rv.Cwd)
		}
		if baseHead == "" {
			a.finishReview(rv, "failed", "there is no commit to compare with")
			return
		}
		tree, err := debate.GitRun(rv.Cwd, nil, "rev-parse", baseHead+"^{tree}")
		if err != nil {
			a.finishReview(rv, "failed", err.Error())
			return
		}
		a.mutateReview(rv, func(r *ImplementReview) { r.Base, r.BaseHead = strings.TrimSpace(tree), baseHead })
	}

	reviewRun := ""
	var last ReviewStep
	for cycle := 1; ; cycle++ {
		head, err := debate.GitSnapshot(rv.Cwd)
		if err != nil {
			a.finishReview(rv, "failed", err.Error())
			return
		}
		text, stat, err := debate.GitChange(rv.Cwd, rv.Base, head)
		if err != nil {
			a.finishReview(rv, "failed", err.Error())
			return
		}
		a.mutateReview(rv, func(r *ImplementReview) { r.Head = head })
		if strings.TrimSpace(text) == "" {
			i := a.beginReviewStep(rv, "review", cycle, rv.Reviewer)
			a.endReviewStep(rv, i, stepOut{}, errors.New("nothing changed since the base: there is nothing to review"), nil)
			a.finishReview(rv, "failed", "nothing changed")
			return
		}
		prompt := debate.ReviewerPrompt(rv, cycle, implAnswer, text, stat, head, reviewRun != "")
		i := a.beginReviewStep(rv, "review", cycle, rv.Reviewer)
		out, err := a.runStepOf(ctx, stepReq{Agent: rv.Reviewer, Cwd: rv.Cwd, Prompt: prompt, Prev: reviewRun, ReadOnly: true,
			Origin: "review", Fresh: debate.ReviewerPrompt(rv, cycle, implAnswer, text, stat, head, false), OnStart: a.onStartStep(rv, i)})
		if out.Run.ID != "" {
			reviewRun = out.Run.ID
		}
		a.endReviewStep(rv, i, out, err, func(st *ReviewStep) {
			st.Verdict, st.Findings = debate.ParseVerdict(out.Answer)
			s := stat
			st.Diff = &s
		})
		if ctx.Err() != nil {
			a.finishReview(rv, "cancelled", "stopped")
			return
		}
		last = a.reviewStepAt(rv, i)
		if last.State != "done" {
			a.finishReview(rv, "failed", "the review did not finish: "+last.Error)
			return
		}
		switch last.Verdict {
		case "APPROVE":
			a.finishReview(rv, "approved", "")
			return
		case "":
			a.finishReview(rv, "changes", "the reviewer gave no VERDICT line")
			return
		}
		if cycle > rv.Cycles {
			a.finishReview(rv, "changes", "")
			return
		}
		// Findings go back to the implementer, on its own session.
		fi := a.beginReviewStep(rv, "fix", cycle, rv.Implementer)
		fix, err := a.runStepOf(ctx, stepReq{Agent: rv.Implementer, Cwd: rv.Cwd, Prompt: debate.FixPrompt(rv, last), Prev: implRun,
			Origin: "review", Fresh: debate.FixPrompt(rv, last) + "\n\nThe task was:\n" + rv.Prompt, OnStart: a.onStartStep(rv, fi)})
		a.endReviewStep(rv, fi, fix, err, nil)
		if ctx.Err() != nil {
			a.finishReview(rv, "cancelled", "stopped")
			return
		}
		if st := a.reviewStepAt(rv, fi); st.State != "done" {
			a.finishReview(rv, "failed", "the fix did not finish: "+st.Error)
			return
		}
		if fix.Run.ID != "" {
			implRun = fix.Run.ID
		}
		implAnswer = fix.Answer
	}
}

func (a *App) reviewStepAt(rv *ImplementReview, i int) ReviewStep {
	s := a.debateStoreOf()
	s.Mu.Lock()
	defer s.Mu.Unlock()
	return rv.Steps[i]
}

// ---- running one step ----

// stepReq is one CLI turn of a debate or a review.
type stepReq struct {
	Agent, Model, Cwd, Prompt string
	// Prev is a run whose session this turn continues; Fresh is the prompt to
	// start from scratch with if that session cannot be continued.
	Prev, Fresh string
	ReadOnly    bool
	Origin      string
	OnStart     func(CLIRun)
}

// stepOut is how a step ended: the run, and its answer.
type stepOut struct {
	Run    CLIRun
	Answer string
}

// stepRunner runs one step and waits for it. Tests swap it for a fake.
type stepRunner func(ctx context.Context, r stepReq) (stepOut, error)

func (a *App) runStepOf(ctx context.Context, r stepReq) (stepOut, error) {
	if a.stepRun != nil {
		return a.stepRun(ctx, r)
	}
	return a.runStepCLI(ctx, r)
}

// runStepCLI runs the step as a CLI run and waits for it to end; ctx ending
// stops the run.
func (a *App) runStepCLI(ctx context.Context, r stepReq) (stepOut, error) {
	if err := ctx.Err(); err != nil {
		return stepOut{}, err
	}
	done := make(chan CLIRun, 1)
	tune := func(o *cliStart) {
		o.ReadOnly = r.ReadOnly
		o.Origin = firstNonEmpty(r.Origin, o.Origin)
		o.Done = func(run CLIRun) {
			select {
			case done <- run:
			default:
			}
		}
	}
	var run CLIRun
	var err error
	if r.Prev != "" {
		run, err = a.followUpCLIRun(r.Prev, r.Prompt, tune)
		if err != nil && r.Fresh != "" && !strings.Contains(err.Error(), "still running") {
			r.Prev, r.Prompt = "", r.Fresh
			err = errors.New("fresh")
		}
	}
	if r.Prev == "" {
		o := cliStart{Agent: r.Agent, Prompt: r.Prompt, Cwd: r.Cwd, Model: r.Model, Origin: "a page"}
		tune(&o)
		run, err = a.startCLIRun(o)
	}
	if err != nil {
		return stepOut{}, err
	}
	if r.OnStart != nil {
		r.OnStart(run)
	}
	select {
	case <-ctx.Done():
		a.CancelCLIRun(run.ID)
		select {
		case fin := <-done:
			return stepOut{Run: fin, Answer: a.answerOf(fin)}, ctx.Err()
		case <-time.After(10 * time.Second):
		}
		return stepOut{Run: run}, ctx.Err()
	case fin := <-done:
		return stepOut{Run: fin, Answer: a.answerOf(fin)}, nil
	}
}

// answerOf is what a finished run said last.
func (a *App) answerOf(r CLIRun) string {
	if t := strings.TrimSpace(r.Summary); t != "" {
		return t
	}
	return a.lastAnswer(r.ID)
}

func (a *App) lastAnswer(id string) string {
	d, err := a.CLIRunDetail(id)
	if err != nil {
		return ""
	}
	for i := len(d.Events) - 1; i >= 0; i-- {
		if d.Events[i].Kind == "text" && strings.TrimSpace(d.Events[i].Text) != "" {
			return strings.TrimSpace(d.Events[i].Text)
		}
	}
	return ""
}

func debatesPath() string { return filepath.Join(backend.DataDir(), "debates.json") }

func (a *App) debateStoreOf() *debate.Store {
	a.debateOnce.Do(func() {
		a.debates = debate.NewStore(debatesPath)
	})
	return a.debates
}
