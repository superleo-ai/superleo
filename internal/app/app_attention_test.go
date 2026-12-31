package app

import (
	"testing"
	"time"
)

func TestUpcomingMeetingsAreShownOnceWithinTheWeek(t *testing.T) {
	now := time.Date(2026, 10, 3, 18, 0, 0, 0, time.FixedZone("CST", 8*3600))
	schedules := []map[string]any{
		{"id": "a", "title": "与Rene的会议", "start_at": "2026-10-06T09:00:00+02:00", "participants": []any{"Rene"}, "location": "Vienna"},
		{"id": "b", "title": "和Rene开会", "start_at": "2026-10-06T09:00:00+02:00", "participants": []any{"Rene"}},
		{"id": "c", "title": "long gone", "start_at": "2026-09-01T09:00:00+02:00"},
		{"id": "d", "title": "too far", "start_at": "2026-11-01T09:00:00+02:00"},
		{"id": "e", "title": "bad time", "start_at": "next tuesday"},
	}
	got := upcomingEvents(schedules, now)
	if len(got) != 1 {
		t.Fatalf("want the one meeting once, got %+v", got)
	}
	m := got[0]
	if m.Ref != "a" || m.Zone != "+02:00" || m.Place != "Vienna" || m.Detail != "With Rene" || m.Level != "soon" {
		t.Fatalf("meeting: %+v", m)
	}
	if !m.At.Equal(time.Date(2026, 10, 6, 7, 0, 0, 0, time.UTC)) {
		t.Fatalf("time %v", m.At)
	}
}

func TestFleetAttentionEmitsTerminalWaitsAndActiveRateLimits(t *testing.T) {
	loc := time.FixedZone("CST", 8*3600)
	now := time.Date(2026, 12, 31, 12, 0, 0, 0, loc)
	resets := time.Date(2026, 12, 31, 13, 10, 0, 0, loc).Unix()
	ov := FleetOverviewData{
		Agents: []FleetAgentMetric{
			{ID: "claude.air", CLI: "claude", Machine: "air", Plan: "Pro", Limited: true, LimitKind: "5h", ResetsAt: resets, TermIdle: 1},
			{ID: "codex", CLI: "codex", Limited: true, LimitKind: "5h", ResetsAt: now.Add(-time.Minute).Unix(), TermIdle: 1}, // expired
			{ID: "claude", CLI: "claude", Limited: true, LimitKind: "5h"},                                                    // no reset & unused
		},
		Sessions: []FleetSessionMetric{
			{
				AgentID: "agy", CLI: "agy", ConvID: "term:|agy|abc", Project: "superleo",
				State: actWaiting, Wait: "permission", Tool: "Bash", Source: "terminal",
				Since: now.Add(-2 * time.Minute).Format(time.RFC3339),
			},
			{
				AgentID: "claude.air", CLI: "claude", Machine: "air", ConvID: "term:air|claude|71eb",
				Project: "qi", State: "limited", Source: "terminal", Limited: true, LimitKind: "5h", ResetsAt: resets,
			},
		},
	}

	items := fleetAttentionItems(ov, now)
	if len(items) != 2 {
		t.Fatalf("want 2 decision items (terminal wait + active limit), got %+v", items)
	}
	if items[0].Kind != "terminal" || items[0].Ref != "term:|agy|abc" || items[0].Level != "needs" {
		t.Fatalf("terminal item mismatch: %+v", items[0])
	}
	if items[1].Kind != "limit" || items[1].Ref != "claude.air" || items[1].Detail != "qi · resets 13:10 · Pro" {
		t.Fatalf("limit item mismatch: %+v", items[1])
	}
}
