package main

import (
	"os"
	"sync"
	"time"
)

// A bounded recent history, shared only by the configured Flex lane. Track
// successful admissions, never retries or customer data. A single large burst
// cannot select the sustained tier.
type flexDemandWindow struct {
	mu    sync.Mutex
	slots [10]struct {
		minute int64
		n      int
	}
}

var flexDemand flexDemandWindow

func (w *flexDemandWindow) observe(now time.Time, admit bool) int {
	w.mu.Lock()
	defer w.mu.Unlock()
	m := now.Unix() / 60
	if admit {
		s := &w.slots[m%10]
		if s.minute != m {
			s.minute = m
			s.n = 0
		}
		s.n++
	}
	total, active := 0, 0
	for _, s := range w.slots {
		if s.n > 0 && s.minute <= m && m-s.minute < 10 {
			total += s.n
			active++
		}
	}
	switch {
	case active >= 5 && total >= 8:
		return 90
	case active >= 2 && total >= 3:
		return 45
	case total >= 1:
		return 25
	default:
		return 10
	}
}

// Retain a short, bounded grace only while a viable worker is starting.
// Explicit operator deadlines, missing signals and unhealthy workers win.
func flexBootGrace(age time.Duration, patience time.Duration, h h3ScaleHealth) bool {
	return os.Getenv("H3_FLEX_FAL_PATIENCE") == "" && age < patience+90*time.Second &&
		h.Workers["unhealthy"] == 0 && h.Jobs.InQueue <= 1 &&
		(h.Workers["initializing"] > 0 || (h.Workers["running"] == 1 && h.Jobs.InProgress == 0))
}

// Reuse the existing five-second reaper poll. No control-plane call on the
// customer response path, and no extra polling for simultaneous jobs.
func flexRecentlyStarting(endpointID string, age, patience time.Duration) bool {
	v, ok := h3ScaleReapers.Load(endpointID)
	if !ok {
		return false
	}
	state := v.(*h3ScaleReaperState)
	state.mu.Lock()
	defer state.mu.Unlock()
	return state.running && time.Since(state.healthAt) < 12*time.Second && flexBootGrace(age, patience, state.health)
}
