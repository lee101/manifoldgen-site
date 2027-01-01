package main

import (
	"net/http"
	"os"
	"testing"
	"time"
)

// Explicit operator smoke test. Never queues a job or pins a GPU.
func TestBloodshotFlexActivation(t *testing.T) {
	if os.Getenv("BLOODSHOT_CHECK_FLEX") != "activate-idle" {
		t.Skip("operator smoke test")
	}
	route, ok := h3FlexLane()
	if !ok || route != h3RouteForPrompt("A crimson kite above the wheat.") {
		t.Fatal("unexpected H3 lane")
	}
	id := route.RunpodEndpointID
	idle := func() bool {
		var h h3ScaleHealth
		_, err := callH3Runpod(id, "/health", http.MethodGet, nil, &h)
		if err != nil {
			t.Fatal(err)
		}
		return h.Jobs.InQueue == 0 && h.Jobs.InProgress == 0 && h.Workers["running"] == 0 && h.Workers["initializing"] == 0
	}
	limit := func() int {
		cfg, err := h3EndpointConfig(id)
		if err != nil {
			t.Fatal(err)
		}
		return cfg.WorkersMax
	}
	if limit() != 0 || !idle() {
		t.Skip("live traffic or already enabled; not changing capacity")
	}
	if err := h3SetWorkersMax(id, 1); err != nil {
		t.Fatal(err)
	}
	defer func() {
		if limit() != 1 || !idle() {
			t.Log("capacity changed or work in flight; leave to normal idle guard")
			return
		}
		if err := h3SetWorkersMax(id, 0); err != nil {
			t.Error(err)
			return
		}
		if limit() != 0 {
			t.Error("idle limit not restored")
		}
	}()
	time.Sleep(2 * time.Second)
	if limit() != 1 {
		t.Fatal("did not activate")
	}
	t.Log("H3 Flex: production route, guarded scale-up and health OK")
}
