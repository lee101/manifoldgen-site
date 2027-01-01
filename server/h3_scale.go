package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// RunPod occasionally leaves H3 workers warm indefinitely even with
// workersMin=0 and idleTimeout=5. Keep the endpoint object paused between
// bursts, activate it immediately before submission, then force it back to
// zero after the last queued/running job finishes.
var (
	h3ScaleControlClient    = &http.Client{Timeout: 30 * time.Second}
	h3ScaleLocks            sync.Map
	h3ScaleReapers          sync.Map
	h3ScalePropagationDelay = 5 * time.Second
	// Last workersMax this process wrote per endpoint. A burst of submissions
	// skips the control-plane GET while it is fresh; a paused endpoint is still
	// recovered by the ENDPOINT_PAUSED retry in submitScaledH3RunpodJob.
	h3KnownWorkersMax sync.Map
	h3KnownMaxTTL     = 60 * time.Second
)

type h3KnownMax struct {
	workersMax int
	at         time.Time
}

func h3NoteWorkersMax(endpointID string, workersMax int, err error) error {
	if err != nil {
		h3KnownWorkersMax.Delete(endpointID)
		return err
	}
	h3KnownWorkersMax.Store(endpointID, h3KnownMax{workersMax, time.Now()})
	return nil
}

// h3CurrentWorkersMax is the endpoint's workersMax: the recent known value, else one control-plane GET.
func h3CurrentWorkersMax(endpointID string) (int, error) {
	if current, fresh := h3FreshWorkersMax(endpointID); fresh {
		return current, nil
	}
	config, err := h3EndpointConfig(endpointID)
	if err != nil {
		return 0, err
	}
	h3KnownWorkersMax.Store(endpointID, h3KnownMax{config.WorkersMax, time.Now()})
	return config.WorkersMax, nil
}

func h3FreshWorkersMax(endpointID string) (int, bool) {
	if value, ok := h3KnownWorkersMax.Load(endpointID); ok {
		known := value.(h3KnownMax)
		if time.Since(known.at) < h3KnownMaxTTL {
			return known.workersMax, true
		}
	}
	return 0, false
}

type h3ScaleReaperState struct {
	mu         sync.Mutex
	generation uint64
	running    bool
	health     h3ScaleHealth
	healthAt   time.Time
}

type h3ScaleEndpoint struct {
	WorkersMax int `json:"workersMax"`
}

type h3ScaleHealth struct {
	Jobs struct {
		InProgress int `json:"inProgress"`
		InQueue    int `json:"inQueue"`
	} `json:"jobs"`
	Workers map[string]int `json:"workers"`
}

// h3EndpointScaleLock keeps pause/unpause atomic for one endpoint without
// making an unrelated endpoint wait through its control-plane propagation or
// 30-second worker drain.
func h3EndpointScaleLock(endpointID string) *sync.Mutex {
	value, _ := h3ScaleLocks.LoadOrStore(endpointID, &sync.Mutex{})
	return value.(*sync.Mutex)
}

func h3DesiredWorkersMax(route h3WorkerRoute) int {
	defaultMax, envName := 2, "H3_NORMAL_RUNPOD_MAX_WORKERS"
	switch route.Variant {
	case h3PinkCherryVariant:
		defaultMax, envName = 1, "H3_PINKCHERRY_RUNPOD_MAX_WORKERS"
	case h3LtxVariant:
		defaultMax, envName = 2, "H3_LTX_RUNPOD_MAX_WORKERS"
	case h3FlexVariant:
		defaultMax, envName = 3, "H3_FLEX_RUNPOD_MAX_WORKERS"
	}
	if configured, err := strconv.Atoi(strings.TrimSpace(os.Getenv(envName))); err == nil && configured > 0 {
		return configured
	}
	return defaultMax
}

func h3ControlRequest(method, requestURL string, payload interface{}, output interface{}) error {
	key := h3RunpodAPIKey()
	if key == "" {
		return fmt.Errorf("H3_RUNPOD_API_KEY is not configured")
	}
	if err := runpodSpendCapBlocks(method, requestURL, payload); err != nil {
		return err
	}
	if runpodScaleUpPayload(payload) {
		if err := runpodArchiveBlocks(method, runpodEndpointIDFromControlURL(requestURL)); err != nil {
			return err
		}
	}
	// Translate after checking the logical endpoint and min/max against both guards.
	if base := h3ControlBase(); strings.HasSuffix(base, "/v2") && strings.HasPrefix(requestURL, base+"/endpoints/") {
		requestURL = strings.TrimSuffix(strings.Replace(requestURL, base+"/endpoints/", base+"/serverless/", 1), "/update")
		if method != http.MethodGet {
			settings, ok := payload.(map[string]interface{})
			if !ok || (settings["scalerType"] != "REQUEST_COUNT" && settings["scalerType"] != "QUEUE_DELAY") {
				return fmt.Errorf("unsupported RunPod capacity settings")
			}
			method, payload = http.MethodPatch, runpodV2Capacity(settings)
		}
	}
	var body io.Reader
	if payload != nil {
		encoded, err := json.Marshal(payload)
		if err != nil {
			return err
		}
		body = bytes.NewReader(encoded)
	}
	req, err := http.NewRequest(method, requestURL, body)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "manifoldgen-control/1.0")
	response, err := h3ScaleControlClient.Do(req)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	if err != nil {
		return err
	}
	if response.StatusCode >= 300 {
		return fmt.Errorf("RunPod endpoint control returned %d: %s", response.StatusCode, tailOutput(raw))
	}
	if output != nil && json.Unmarshal(raw, output) != nil {
		return fmt.Errorf("RunPod endpoint control returned invalid JSON")
	}
	return nil
}

func h3ControlBase() string {
	return strings.TrimRight(getEnv("H3_RUNPOD_CONTROL_URL", "https://api.runpod.io/v2"), "/")
}

func runpodV2Capacity(settings map[string]interface{}) map[string]interface{} {
	// Queue + request-count rejects idleTimeout. The application reaper still
	// owns the grace period; never change a partial max-only update into a pin.
	workers := map[string]interface{}{}
	if min, ok := settings["workersMin"]; ok {
		workers["min"] = min
	}
	if max, ok := settings["workersMax"]; ok {
		workers["max"] = max
	}
	out := map[string]interface{}{
		"workers": workers,
		"scaling": map[string]interface{}{"type": "REQUEST_COUNT", "requestCount": settings["scalerValue"]},
	}
	if settings["scalerType"] == "QUEUE_DELAY" {
		out["scaling"] = map[string]interface{}{"type": "QUEUE_DELAY", "queueDelay": settings["scalerValue"]}
		workers["idleTimeout"] = settings["idleTimeout"]
	}
	if timeout, ok := settings["executionTimeoutMs"]; ok {
		out["timeout"] = timeout
	}
	if enabled, ok := settings["flashboot"].(bool); ok {
		out["flashboot"] = "OFF"
		if enabled {
			out["flashboot"] = "FLASHBOOT"
		}
	}
	return out
}

func h3EndpointConfig(endpointID string) (h3ScaleEndpoint, error) {
	var config h3ScaleEndpoint
	if strings.HasSuffix(h3ControlBase(), "/v2") {
		var response struct {
			Workers struct {
				Max *int `json:"max"`
			} `json:"workers"`
		}
		if err := h3ControlRequest(http.MethodGet, h3ControlBase()+"/serverless/"+url.PathEscape(endpointID), nil, &response); err != nil {
			return config, err
		}
		if response.Workers.Max == nil || *response.Workers.Max < 0 {
			return config, fmt.Errorf("RunPod omitted worker limit")
		}
		config.WorkersMax = *response.Workers.Max
		return config, nil
	}
	err := h3ControlRequest(
		http.MethodGet,
		h3ControlBase()+"/endpoints/"+url.PathEscape(endpointID),
		nil,
		&config,
	)
	return config, err
}

func h3EndpointIdleSeconds(endpointID string) int {
	// The managed timeout and the application reaper both follow demand.
	if flex, ok := h3FlexLane(); ok && endpointID == flex.RunpodEndpointID {
		if configured, err := strconv.Atoi(strings.TrimSpace(os.Getenv("H3_FLEX_RUNPOD_IDLE_SECONDS"))); err == nil && configured >= 5 && configured <= 600 {
			return configured
		}
		if os.Getenv("H3_FLEX_ADAPTIVE_IDLE") == "0" {
			return 60
		}
		return flexDemand.observe(time.Now(), false)
	}
	_, pink := h3LaneEnv("H3_PINKCHERRY")
	if endpointID == "" || endpointID != pink {
		return 5
	}
	if configured, err := strconv.Atoi(strings.TrimSpace(os.Getenv("H3_PINKCHERRY_RUNPOD_IDLE_SECONDS"))); err == nil && configured >= 5 && configured <= 600 {
		return configured
	}
	return 5
}

// h3EndpointSettings are the per-endpoint execution timeout and FlashBoot values pushed on every scale.
// The flex endpoint runs with FlashBoot OFF and a 30 min cap: FlashBoot-restored workers came back with stale GPU
// state and wedged jobs for the full timeout (2026-10-31: restored workers wedged, fresh boots of the same prompts
// finished), and no flex job legitimately needs more than a few minutes.
func h3EndpointSettings(endpointID string) (executionTimeoutMs int, flashboot bool) {
	if flex, ok := h3FlexLane(); ok && endpointID == flex.RunpodEndpointID {
		return 30 * 60 * 1000, false
	}
	return 2 * 60 * 60 * 1000, true
}

var h3WorkerQuotaAtMost = regexp.MustCompile(`at most (\d+)`)

// h3SetWorkersMax raises or lowers an endpoint's max workers. When the RunPod
// account worker quota would be exceeded, RunPod says how many this endpoint can
// still have ("... to at most N"); retry once with that so generation still runs
// (slower under load) instead of failing every request.
func h3SetWorkersMax(endpointID string, workersMax int) error {
	err := h3SetWorkersMaxExact(endpointID, workersMax)
	if err == nil || workersMax < 2 || !strings.Contains(err.Error(), "worker quota") {
		return err
	}
	match := h3WorkerQuotaAtMost.FindStringSubmatch(err.Error())
	if match == nil {
		return err
	}
	allowed, convErr := strconv.Atoi(match[1])
	if convErr != nil || allowed < 1 || allowed >= workersMax {
		return err
	}
	log.Printf("[h3] RunPod worker quota caps %s at %d workers (wanted %d)", endpointID, allowed, workersMax)
	return h3SetWorkersMaxExact(endpointID, allowed)
}

func h3SetWorkersMaxExact(endpointID string, workersMax int) error {
	executionTimeoutMs, flashboot := h3EndpointSettings(endpointID)
	scaler, value, idle := "REQUEST_COUNT", 1, h3EndpointIdleSeconds(endpointID)
	// REQUEST_COUNT ignores the idle timeout. Use the provider's queue-delay
	// scaler only for active Flex, leaving the other lanes and pause untouched.
	if lane, ok := h3FlexLane(); ok && lane.RunpodEndpointID == endpointID && workersMax > 0 && strings.HasSuffix(h3ControlBase(), "/v2") && os.Getenv("H3_FLEX_ADAPTIVE_IDLE") != "0" {
		scaler, value = "QUEUE_DELAY", 2
		if idle == 10 && os.Getenv("H3_FLEX_RUNPOD_IDLE_SECONDS") == "" {
			idle = 25
		}
	}
	return h3NoteWorkersMax(endpointID, workersMax, h3ControlRequest(
		http.MethodPost,
		h3ControlBase()+"/endpoints/"+url.PathEscape(endpointID)+"/update",
		map[string]interface{}{
			"workersMin": 0, "workersMax": workersMax, "idleTimeout": idle,
			"executionTimeoutMs": executionTimeoutMs, "flashboot": flashboot,
			"scalerType": scaler, "scalerValue": value,
		},
		nil,
	))
}

func submitScaledH3RunpodJob(route h3WorkerRoute, input map[string]interface{}, queued *h3RunpodQueuedJob) (int, error) {
	lock := h3EndpointScaleLock(route.RunpodEndpointID)
	lock.Lock()
	defer lock.Unlock()
	desiredMax := h3DesiredWorkersMax(route)
	current, err := h3CurrentWorkersMax(route.RunpodEndpointID)
	if err != nil {
		return 0, err
	}
	if current != desiredMax {
		if err := h3SetWorkersMax(route.RunpodEndpointID, desiredMax); err != nil {
			return 0, err
		}
	}
	reasserted := false
	var status int
	if submitRunpodBatchJob(route.RunpodEndpointID, input, runpodJobPolicy(h3JobBudget(route, input)), queued) {
		return http.StatusOK, nil
	}
	for attempt := 0; attempt < 7; attempt++ {
		status, err = callH3Runpod(route.RunpodEndpointID, "/run", http.MethodPost, runpodRunBody(input, h3JobBudget(route, input)), queued)
		paused := status == http.StatusConflict && err != nil && strings.Contains(err.Error(), "ENDPOINT_PAUSED")
		if !paused {
			if route.Variant == h3FlexVariant && err == nil && status >= 200 && status < 300 && queued != nil && queued.ID != "" {
				flexDemand.observe(time.Now(), true)
			}
			return status, err
		}
		// Management reads and queue state can be briefly inconsistent after a
		// pause. Re-assert once, then wait without spawning duplicate rollouts.
		if !reasserted {
			if scaleErr := h3SetWorkersMax(route.RunpodEndpointID, desiredMax); scaleErr != nil {
				return status, scaleErr
			}
			reasserted = true
		}
		time.Sleep(h3ScalePropagationDelay)
	}
	return status, err
}

func scheduleH3ScaleToZero(endpointID string) {
	if strings.TrimSpace(endpointID) == "" {
		return
	}
	value, _ := h3ScaleReapers.LoadOrStore(endpointID, &h3ScaleReaperState{})
	state := value.(*h3ScaleReaperState)
	state.mu.Lock()
	state.generation++
	if state.running {
		state.mu.Unlock()
		return
	}
	state.running = true
	state.mu.Unlock()
	go reapH3Endpoint(endpointID, state)
}

func h3ReaperGeneration(state *h3ScaleReaperState) uint64 {
	state.mu.Lock()
	defer state.mu.Unlock()
	return state.generation
}

func finishH3Reaper(state *h3ScaleReaperState, generation uint64) bool {
	state.mu.Lock()
	defer state.mu.Unlock()
	if state.generation != generation {
		return false
	}
	state.running = false
	return true
}

var h3TrackedJobBusy = func(endpointID string) bool {
	if dbConn == nil {
		return false
	}
	ids, err := dbConn.ActiveRunpodJobIDs(endpointID)
	if err != nil {
		log.Printf("[h3] endpoint=%s active job lookup failed: %v", endpointID, err)
		return true
	}
	return h3RunpodJobsBusy(endpointID, ids)
}

func h3RunpodJobsBusy(endpointID string, providerJobIDs []string) bool {
	prefix := "runpod:" + endpointID + ":"
	for _, id := range providerJobIDs {
		var status struct {
			Status string `json:"status"`
		}
		if _, err := callH3Runpod(endpointID, "/status/"+url.PathEscape(strings.TrimPrefix(id, prefix)), http.MethodGet, nil, &status); err != nil {
			return true
		}
		if status.Status == "IN_QUEUE" || status.Status == "IN_PROGRESS" {
			return true
		}
	}
	return false
}

func reapH3Endpoint(endpointID string, state *h3ScaleReaperState) {
	generation := h3ReaperGeneration(state)
	deadline := time.Now().Add(65 * time.Minute)
	var idleGrace time.Duration
	var idleSince time.Time
	for {
		currentGeneration := h3ReaperGeneration(state)
		if currentGeneration != generation {
			generation = currentGeneration
			deadline = time.Now().Add(65 * time.Minute)
			idleSince = time.Time{}
		}
		if time.Now().After(deadline) {
			if finishH3Reaper(state, generation) {
				return
			}
			continue
		}

		// Serialize only the idle recheck and the update. Worker drain polling is
		// deliberately outside this lock, so a new request can immediately
		// reactivate this endpoint and other endpoints never wait behind it.
		lock := h3EndpointScaleLock(endpointID)
		lock.Lock()
		var health h3ScaleHealth
		_, err := callH3Runpod(endpointID, "/health", http.MethodGet, nil, &health)
		state.mu.Lock()
		if err == nil {
			state.health, state.healthAt = health, time.Now()
		} else {
			state.healthAt = time.Time{}
		}
		state.mu.Unlock()
		requestedZero := false
		idle := err == nil && health.Jobs.InProgress == 0 && health.Jobs.InQueue == 0 && !h3TrackedJobBusy(endpointID)
		if !idle {
			idleSince = time.Time{}
		} else if idleSince.IsZero() {
			idleSince = time.Now()
			idleGrace = time.Duration(h3EndpointIdleSeconds(endpointID)-5) * time.Second
		}
		if idle && time.Since(idleSince) >= idleGrace {
			err = h3SetWorkersMax(endpointID, 0)
			requestedZero = err == nil
		}
		lock.Unlock()
		if err != nil {
			log.Printf("[h3] endpoint=%s scale-to-zero check failed: %v", endpointID, err)
		}

		if requestedZero {
			drainDeadline := time.Now().Add(30 * time.Second)
			for time.Now().Before(drainDeadline) {
				if h3ReaperGeneration(state) != generation {
					break
				}
				var drained h3ScaleHealth
				if _, healthErr := callH3Runpod(endpointID, "/health", http.MethodGet, nil, &drained); healthErr == nil {
					// A request can arrive after the zero update. Queue state is
					// authoritative even before a replacement worker appears.
					if drained.Jobs.InProgress > 0 || drained.Jobs.InQueue > 0 {
						break
					}
					live := 0
					for _, count := range drained.Workers {
						live += count
					}
					if live == 0 && finishH3Reaper(state, generation) {
						log.Printf("[h3] endpoint=%s scaled to zero", endpointID)
						return
					}
				}
				time.Sleep(3 * time.Second)
			}
			if h3ReaperGeneration(state) == generation {
				log.Printf("[h3] endpoint=%s scale-to-zero still draining after 30s", endpointID)
			}
		}
		time.Sleep(5 * time.Second)
	}
}
