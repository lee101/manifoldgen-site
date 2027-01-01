package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestRunpodV2Control(t *testing.T) {
	var patches atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer key" {
			t.Error("auth")
		}
		switch r.URL.Path {
		case "/v2/serverless/flex":
			if r.Method == "GET" {
				fmt.Fprint(w, `{"workers":{"max":2}}`)
				return
			}
			var b struct {
				Workers map[string]int
				Scaling struct {
					Type         string
					RequestCount int
				}
				Flashboot string
				Timeout   int
			}
			if err := json.NewDecoder(r.Body).Decode(&b); err != nil {
				t.Error(err)
			}
			if r.Method != "PATCH" || len(b.Workers) != 2 || b.Workers["max"] != 0 || b.Flashboot != "OFF" || b.Scaling.Type != "REQUEST_COUNT" || b.Scaling.RequestCount != 1 || b.Timeout != 1800000 {
				t.Errorf("unexpected patch %+v", b)
			}
			patches.Add(1)
		case "/v2/billing/serverless":
			if r.URL.Query().Get("serverlessId") != "flex" {
				t.Error("billing id")
			}
			fmt.Fprint(w, `{"metadata":{"recordCount":1},"records":[{"serverlessId":"flex","totalAmount":5.89,"timeBilledMs":3600000}]}`)
		default:
			t.Error(r.URL.Path)
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	for _, k := range []string{"MUSIC3_RUNPOD_ENDPOINT_ID", "MUSIC3_FAST_RUNPOD_ENDPOINT_ID", "MUSIC3_XFAST_RUNPOD_ENDPOINT_ID", "VIDEO_CONTROL_RUNPOD_ENDPOINT_ID", "RUNPOD_ARCHIVED_ENDPOINT_IDS"} {
		t.Setenv(k, "")
	}
	t.Setenv("YUE_RUNPOD_ENDPOINT_ID", "flex")
	t.Setenv("H3_FLEX_RUNPOD_ENDPOINT", "flex")
	t.Setenv("H3_RUNPOD_API_KEY", "key")
	t.Setenv("H3_RUNPOD_CONTROL_URL", server.URL+"/v2")
	path := filepath.Join(t.TempDir(), "caps")
	if err := os.WriteFile(path, []byte(`{"capped":{"flex":{}}}`), 0600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("RUNPOD_SPEND_CAP_FILE", path)
	defer h3KnownWorkersMax.Delete("flex")
	defer setRunpodObservedHourlyUSD("flex", 0)
	if ep, err := h3EndpointConfig("flex"); err != nil || ep.WorkersMax != 2 {
		t.Fatalf("read %+v %v", ep, err)
	}
	if h3SetWorkersMaxExact("flex", 2) == nil {
		t.Fatal("cap bypass")
	}
	if err := h3SetWorkersMaxExact("flex", 0); err != nil || patches.Load() != 1 {
		t.Fatalf("shutdown %v", err)
	}
	if err := refreshRunpodBilledRates(time.Now()); err != nil || runpodObservedHourlyUSD("flex") != 5.89 {
		t.Fatalf("billing %v", err)
	}
}

func TestRunpodBatchCancelRace(t *testing.T) {
	var runs atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/test/batch/b":
			fmt.Fprint(w, `{"id":"b","status":"FINALIZED"}`)
		case "/test/batch/b/cancel":
			fmt.Fprint(w, `{"id":"b","status":"CANCELLED","requestInProgress":1}`)
		case "/test/batch/c":
			fmt.Fprint(w, `{"id":"c","status":"FINALIZED"}`)
		case "/test/batch/c/cancel":
			fmt.Fprint(w, `{"id":"c","status":"CANCELLED"}`)
		case "/test/run":
			runs.Add(1)
			fmt.Fprint(w, `{"id":"run"}`)
		default:
			t.Error(r.URL.Path)
		}
	}))
	defer server.Close()
	t.Setenv("H3_RUNPOD_BASE_URL", server.URL)
	t.Setenv("H3_RUNPOD_API_KEY", "k")
	t.Setenv("RUNPOD_SPEND_CAP_FILE", t.TempDir()+"/none")
	for _, id := range []string{"b", "c"} {
		runpodBatchJobs.Store(id, &runpodBatchJob{endpointID: "test", batchID: id})
		var wg sync.WaitGroup
		for i := 0; i < 3; i++ {
			wg.Add(1)
			go func() { defer wg.Done(); runpodBatchExpire("test", id) }()
		}
		wg.Wait()
		runpodBatchJobs.Delete(id)
		if id == "b" && runs.Load() != 0 {
			t.Fatal("started batch billed twice")
		}
	}
	if runs.Load() != 1 {
		t.Errorf("%d fallback calls", runs.Load())
	}
}
