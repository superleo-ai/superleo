package app

// Thin Wails adapter over internal/turnjournal.
//
//	POST /api/rpc/TurnTraces  [20]
//	POST /api/rpc/TurnTrace   ["<requestId>"]

import "github.com/liliang-cn/superleo/internal/turnjournal"

// TraceEvent is one step of a turn.
type TraceEvent = turnjournal.TraceEvent

// TurnTrace is a turn as the journal saw it.
type TurnTrace = turnjournal.TurnTrace

// TurnTraces is the latest turns, newest first, without their steps: what
// was asked, who was given it and who answered, how long it took, and for
// one still running how long it has been quiet.
func (a *App) TurnTraces(limit int) []TurnTrace {
	return a.turnLog.Traces(limit)
}

// TurnTrace is one turn with every step it took, by its request id (or the
// first characters of it, as the log prints it).
func (a *App) TurnTrace(id string) (TurnTrace, error) {
	return a.turnLog.Trace(id)
}
