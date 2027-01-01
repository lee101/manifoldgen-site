package main

import (
	"testing"
	"time"
)

func TestFlexLoadTransitions(t *testing.T) {
	var w flexDemandWindow
	now := time.Unix(180000, 0)
	if w.observe(now, false) != 10 {
		t.Fatal("quiet")
	}
	for i := 0; i < 300; i++ {
		if w.observe(now, true) != 25 {
			t.Fatal("burst pinned")
		}
	}
	if w.observe(now.Add(time.Minute), true) != 45 {
		t.Fatal("returning")
	}
	for i := 2; i <= 4; i++ {
		w.observe(now.Add(time.Duration(i)*time.Minute), true)
	}
	if w.observe(now.Add(4*time.Minute), false) != 90 {
		t.Fatal("sustained")
	}
	if w.observe(now.Add(14*time.Minute), false) != 10 {
		t.Fatal("cooldown")
	}
}
func TestFlexGraceBounded(t *testing.T) {
	t.Setenv("H3_FLEX_FAL_PATIENCE", "")
	const p = 90 * time.Second
	h := h3ScaleHealth{Workers: map[string]int{"initializing": 1}}
	h.Jobs.InQueue = 1
	if !flexBootGrace(156*time.Second, p, h) || flexBootGrace(p+90*time.Second, p, h) {
		t.Fatal("deadline")
	}
	h.Workers["unhealthy"] = 1
	if flexBootGrace(p, p, h) {
		t.Fatal("unhealthy")
	}
	delete(h.Workers, "unhealthy")
	h.Jobs.InQueue = 2
	if flexBootGrace(p, p, h) {
		t.Fatal("backlog")
	}
	h.Jobs.InQueue = 1
	t.Setenv("H3_FLEX_FAL_PATIENCE", "90s")
	if flexBootGrace(p, p, h) {
		t.Fatal("explicit deadline")
	}
}
func TestFlexQueueDelayWorkers(t *testing.T) {
	x := runpodV2Capacity(map[string]interface{}{"scalerType": "QUEUE_DELAY", "scalerValue": 2, "workersMin": 0, "workersMax": 3, "idleTimeout": 25})
	workers := x["workers"].(map[string]interface{})
	scale := x["scaling"].(map[string]interface{})
	if workers["min"] != 0 || workers["max"] != 3 || workers["idleTimeout"] != 25 || scale["queueDelay"] != 2 || scale["type"] != "QUEUE_DELAY" {
		t.Fatal(x)
	}
}

func TestFlexStaleHealthDoesNotDelay(t *testing.T) {
	t.Setenv("H3_FLEX_FAL_PATIENCE", "")
	state := &h3ScaleReaperState{running: true, healthAt: time.Now(), health: h3ScaleHealth{Workers: map[string]int{"initializing": 1}}}
	h3ScaleReapers.Store("test-grace", state)
	defer h3ScaleReapers.Delete("test-grace")
	if !flexRecentlyStarting("test-grace", 95*time.Second, 90*time.Second) {
		t.Fatal("fresh")
	}
	state.healthAt = time.Now().Add(-20 * time.Second)
	if flexRecentlyStarting("test-grace", 95*time.Second, 90*time.Second) {
		t.Fatal("stale")
	}
}
