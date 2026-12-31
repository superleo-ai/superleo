package app

// Debate: Wails adapter and CLI orchestration over internal/debate.
//
//  1. Position: each agent investigates the project read-only and answers,
//     citing file:line, ending with its key claims.
//  2. Review rounds: each is handed the other's latest answer verbatim, checks
//     those claims against the code, and ends with AGREE / DISAGREE / REVISED
//     lines. Both go at once; each keeps its own CLI session across rounds.
//  3. Conclusion: the judge reads the whole transcript and writes Verdict,
//     Agreed, Disagreements and Next steps.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/liliang-cn/superleo/internal/debate"
)

type (
	DebateRequest      = debate.Request
	DebateStance       = debate.Stance
	DebateStep         = debate.Step
	DebateDisagreement = debate.Disagreement
	DebateConclusion   = debate.Conclusion
	Debate             = debate.Debate
)

// StartDebate starts a debate in the background.
func (a *App) StartDebate(req DebateRequest) (Debate, error) {
	req.Topic = strings.TrimSpace(req.Topic)
	if req.Topic == "" {
		return Debate{}, errors.New("the question is empty")
	}
	agents := []string{}
	for _, ag := range req.Agents {
		if ag = strings.TrimSpace(ag); ag != "" {
			agents = append(agents, ag)
		}
	}
	if len(agents) == 0 {
		agents = []string{"claude", "codex"}
	}
	if len(agents) != 2 {
		return Debate{}, errors.New("a debate needs two agents")
	}
	models := []string{"", ""}
	for i := range models {
		if i < len(req.Models) {
			models[i] = strings.TrimSpace(req.Models[i])
		}
	}
	rounds := req.Rounds
	if rounds == 0 {
		rounds = 2
	}
	if rounds < 1 || rounds > 3 {
		return Debate{}, errors.New("rounds are 1 to 3")
	}
	judge := strings.TrimSpace(req.Judge)
	if judge == "" {
		judge = "queen"
	}
	for _, ag := range append(append([]string{}, agents...), judge) {
		if ag == "queen" {
			continue
		}
		if _, _, ok := splitRemoteCLI(ag); ok {
			return Debate{}, fmt.Errorf("%s: a debate runs on this machine's CLIs", ag)
		}
		if a.stepRun == nil {
			if _, err := a.validateLocalCLI(ag); err != nil {
				return Debate{}, err
			}
		}
	}
	dir, err := a.reviewCwd(req.Cwd, agents[0])
	if err != nil {
		return Debate{}, err
	}
	d := &Debate{ID: uuid.NewString(), Topic: req.Topic, Cwd: dir, Agents: agents, Models: models, Rounds: rounds,
		Judge: judge, JudgeAgent: a.judgeAgent(judge, agents), State: "running", Started: time.Now(), Steps: []DebateStep{}}
	s := a.debateStoreOf()
	ctx, cancel := context.WithCancel(context.Background())
	s.Mu.Lock()
	s.Debates[d.ID] = d
	s.Cancels[d.ID] = cancel
	s.SaveLocked()
	out := *d
	s.Mu.Unlock()
	a.pushDebate(d)
	go a.runDebate(ctx, d, 0)
	return out, nil
}

// judgeAgent is the CLI that judges: the one asked for, or for "queen" the
// first of the queen's engines that is a CLI here, else the first debater.
func (a *App) judgeAgent(judge string, agents []string) string {
	if judge != "queen" {
		return judge
	}
	a.mu.Lock()
	var engines []string
	if a.settings != nil {
		engines = a.settings.Hive.QueenEnginesOn()
	}
	a.mu.Unlock()
	for _, e := range engines {
		if e == "" || e == "superleo" {
			continue
		}
		if _, _, remote := splitRemoteCLI(e); remote {
			continue
		}
		if a.stepRun != nil {
			return e
		}
		if _, err := a.validateLocalCLI(e); err == nil {
			return e
		}
	}
	return agents[0]
}

// Debates lists debates newest first, without their steps.
func (a *App) Debates() []Debate {
	s := a.debateStoreOf()
	s.Mu.Lock()
	defer s.Mu.Unlock()
	out := []Debate{}
	for _, d := range s.Debates {
		c := *d
		c.Steps, c.Conclusion = nil, nil
		out = append(out, c)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Started.After(out[j].Started) })
	return out
}

// DebateDetail is one debate with everything said.
func (a *App) DebateDetail(id string) (Debate, error) {
	s := a.debateStoreOf()
	s.Mu.Lock()
	defer s.Mu.Unlock()
	d := s.Debates[id]
	if d == nil {
		return Debate{}, fmt.Errorf("no debate %s", id)
	}
	return debate.CopyDebate(d), nil
}

// CancelDebate stops a debate and every step it has going.
func (a *App) CancelDebate(id string) string {
	s := a.debateStoreOf()
	s.Mu.Lock()
	cancel := s.Cancels[id]
	s.Mu.Unlock()
	if cancel == nil {
		return "that debate is not running"
	}
	cancel()
	return "ok"
}

// ContinueDebate runs one more round of review and writes a new conclusion.
func (a *App) ContinueDebate(id string) (Debate, error) {
	s := a.debateStoreOf()
	s.Mu.Lock()
	d := s.Debates[id]
	if d == nil {
		s.Mu.Unlock()
		return Debate{}, fmt.Errorf("no debate %s", id)
	}
	if d.State == "running" {
		s.Mu.Unlock()
		return Debate{}, errors.New("this debate is still going")
	}
	if !debate.HasDone(d, "position") {
		s.Mu.Unlock()
		return Debate{}, errors.New("nobody took a position, so there is nothing to continue")
	}
	d.Rounds++
	d.State, d.Error, d.Ended = "running", "", nil
	ctx, cancel := context.WithCancel(context.Background())
	s.Cancels[d.ID] = cancel
	s.SaveLocked()
	out := debate.CopyDebate(d)
	round := d.Rounds
	s.Mu.Unlock()
	a.pushDebate(d)
	go a.runDebate(ctx, d, round)
	return out, nil
}

// ---- the flow ----

func (a *App) mutateDebate(d *Debate, f func(*Debate)) {
	s := a.debateStoreOf()
	s.Mu.Lock()
	f(d)
	s.SaveLocked()
	s.Mu.Unlock()
	a.pushDebate(d)
}

func (a *App) pushDebateID(id string) {
	s := a.debateStoreOf()
	s.Mu.Lock()
	d := s.Debates[id]
	s.Mu.Unlock()
	if d != nil {
		a.pushDebate(d)
	}
}

func (a *App) pushDebate(d *Debate) {
	s := a.debateStoreOf()
	s.Mu.Lock()
	raw, _ := json.Marshal(d)
	s.Mu.Unlock()
	var m map[string]any
	if json.Unmarshal(raw, &m) == nil {
		a.emit("debate:update", m)
	}
}

// finishDebate ends the run and drops its cancel in one step: a continue
// that lands as soon as the state reads finished installs its own cancel,
// which must not be the one this run then calls.
func (a *App) finishDebate(d *Debate, state, msg string) {
	s := a.debateStoreOf()
	s.Mu.Lock()
	now := time.Now()
	d.State, d.Error, d.Ended = state, msg, &now
	if c := s.Cancels[d.ID]; c != nil {
		c()
	}
	delete(s.Cancels, d.ID)
	s.SaveLocked()
	s.Mu.Unlock()
	a.pushDebate(d)
}

// runDebate goes through the phases. round is where to pick up: 0 from the
// start, otherwise the one review round to add before concluding again.
func (a *App) runDebate(ctx context.Context, d *Debate, round int) {
	agents := d.Agents
	if round == 0 {
		a.debatePhase(ctx, d, "position", 0, agents)
		if ctx.Err() != nil {
			a.finishDebate(d, "cancelled", "stopped")
			return
		}
		if !debate.HasDone(d, "position") {
			a.finishDebate(d, "failed", "neither agent gave a position")
			return
		}
		for r := 1; r <= d.Rounds; r++ {
			a.debatePhase(ctx, d, "review", r, agents)
			if ctx.Err() != nil {
				a.finishDebate(d, "cancelled", "stopped")
				return
			}
		}
	} else {
		a.debatePhase(ctx, d, "review", round, agents)
		if ctx.Err() != nil {
			a.finishDebate(d, "cancelled", "stopped")
			return
		}
	}
	i := a.beginDebateStep(d, "conclusion", 0, 0, d.JudgeAgent, true)
	out, err := a.runStepOf(ctx, stepReq{Agent: d.JudgeAgent, Model: debate.ModelFor(d, d.JudgeAgent), Cwd: d.Cwd, ReadOnly: true,
		Prompt: debate.JudgePrompt(d), Origin: "debate", OnStart: a.onDebateStart(d, i)})
	a.endDebateStep(d, i, out, err)
	if ctx.Err() != nil {
		a.finishDebate(d, "cancelled", "stopped")
		return
	}
	st := a.debateStepAt(d, i)
	if st.State != "done" {
		a.finishDebate(d, "failed", "the judge did not finish: "+st.Error)
		return
	}
	c := debate.ParseConclusion(st.Text, d.Agents)
	c.Judge = d.JudgeAgent
	a.mutateDebate(d, func(d *Debate) { d.Conclusion = &c })
	a.finishDebate(d, "done", "")
}

func (a *App) debateStepAt(d *Debate, i int) DebateStep {
	s := a.debateStoreOf()
	s.Mu.Lock()
	defer s.Mu.Unlock()
	return d.Steps[i]
}

func (a *App) beginDebateStep(d *Debate, phase string, round, side int, agent string, readOnly bool) int {
	var i int
	a.mutateDebate(d, func(d *Debate) {
		d.Steps = append(d.Steps, DebateStep{ID: uuid.NewString(), Phase: phase, Round: round, Agent: agent, Side: side,
			State: "running", Started: time.Now(), ReadOnly: readOnly && debate.CLICanBeReadOnly(agent)})
		i = len(d.Steps) - 1
	})
	return i
}

func (a *App) onDebateStart(d *Debate, i int) func(CLIRun) {
	return func(r CLIRun) {
		a.mutateDebate(d, func(d *Debate) { d.Steps[i].Run = r.ID })
	}
}

func (a *App) endDebateStep(d *Debate, i int, out stepOut, err error) {
	a.mutateDebate(d, func(d *Debate) {
		st := &d.Steps[i]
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
		case strings.TrimSpace(out.Answer) == "":
			st.State, st.Error = "failed", "it answered nothing"
		default:
			st.State = "done"
			if st.Phase == "review" {
				st.Stances = debate.ParseStances(out.Answer)
			}
		}
	})
}

// debatePhase runs one step for each agent at once and waits for them all.
func (a *App) debatePhase(ctx context.Context, d *Debate, phase string, round int, agents []string) {
	var wg sync.WaitGroup
	for idx, agent := range agents {
		other := agents[1-idx]
		var otherText string
		var prev string
		a.debateRead(d, func(d *Debate) {
			otherText = debate.LatestAnswer(d, 1-idx)
			prev = debate.LatestRun(d, idx)
		})
		if phase == "review" && strings.TrimSpace(otherText) == "" {
			continue // nothing from the other side to check
		}
		var req stepReq
		model := ""
		if idx < len(d.Models) {
			model = d.Models[idx]
		}
		switch phase {
		case "position":
			req = stepReq{Prompt: debate.PositionPrompt(d, agent)}
		default:
			prompt := debate.ReviewPrompt(d, agent, other, otherText, round)
			req = stepReq{Prompt: prompt, Prev: prev,
				Fresh: prompt + "\n\n(You have no earlier session here, so form your own view of the question first.)"}
		}
		req.Agent, req.Model, req.Cwd, req.ReadOnly, req.Origin = agent, model, d.Cwd, true, "debate"
		i := a.beginDebateStep(d, phase, round, idx, agent, true)
		req.OnStart = a.onDebateStart(d, i)
		wg.Add(1)
		go func() {
			defer wg.Done()
			out, err := a.runStepOf(ctx, req)
			a.endDebateStep(d, i, out, err)
		}()
	}
	wg.Wait()
}

func (a *App) debateRead(d *Debate, f func(*Debate)) {
	s := a.debateStoreOf()
	s.Mu.Lock()
	defer s.Mu.Unlock()
	f(d)
}
