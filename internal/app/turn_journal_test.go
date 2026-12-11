package app

import "testing"

func TestFreshAppTurnTracesIsEmpty(t *testing.T) {
	if tr := (&App{}).TurnTraces(5); len(tr) != 0 {
		t.Fatalf("a fresh app has turns: %+v", tr)
	}
}
