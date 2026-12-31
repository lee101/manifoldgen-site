package main

import (
	"encoding/json"
	"math"
	"net/http"
	"testing"
	"time"

	"github.com/valyala/fasthttp"
)

// TestCPUAIContract exercises the H3 request and admission boundary without
// constructing a provider client, loading model weights or starting a server.
func TestCPUAIContract(t *testing.T) {
	t.Setenv("CREDIT_PRICE_USD", "0.01")
	var req ServiceUsageRequest
	if err := json.Unmarshal([]byte(`{"service":"h3_image","prompt":"  morning mist  ","width":1792,"height":1024,"num_steps":20,"seed":17}`), &req); err != nil {
		t.Fatal(err)
	}
	if err := normalizeH3ImageRequest(&req); err != nil {
		t.Fatal(err)
	}
	if req.Prompt != "morning mist" || req.Width != 1344 || req.Height != 768 || req.NumSteps != 20 || req.Seed != 17 || req.Quant != "int8_convrot" {
		t.Fatalf("unexpected normalized request: %q %dx%d steps=%d seed=%d quant=%q", req.Prompt, req.Width, req.Height, req.NumSteps, req.Seed, req.Quant)
	}
	usd, credits := h3ImageEstimate(req)
	if math.Abs(usd-0.59) > 1e-9 || math.Abs(credits-59) > 1e-9 {
		t.Fatalf("quality estimate: $%v, %v credits", usd, credits)
	}
	// The 60% preflight hold is 35.4 credits. Crossing it must change
	// admission before any request can reach a paid worker.
	var ctx fasthttp.RequestCtx
	if !rejectCreditsBelowEstimate(&ctx, &User{Credits: 35}, usd, meteredPreflightShare) || ctx.Response.StatusCode() != http.StatusPaymentRequired {
		t.Fatal("underfunded request must return 402")
	}
	var response struct{ Code string }
	if err := json.Unmarshal(ctx.Response.Body(), &response); err != nil || response.Code != "subscription_required" {
		t.Fatalf("unexpected paywall response: %s", ctx.Response.Body())
	}
	if rejectCreditsBelowEstimate(&fasthttp.RequestCtx{}, &User{Credits: 36}, usd, meteredPreflightShare) {
		t.Fatal("sufficient credits rejected")
	}
	input := map[string]interface{}{"task": "image", "steps": req.NumSteps}
	body := runpodRunBody(input, h3JobBudget(h3WorkerRoute{Variant: h3NormalVariant}, input))
	policy, ok := body["policy"].(map[string]interface{})
	if !ok || policy["executionTimeout"] != (40*time.Minute).Milliseconds() || policy["ttl"] != (70*time.Minute).Milliseconds() {
		t.Fatalf("unexpected image job lifetime: %v", body["policy"])
	}
	req.NumSteps = 21
	if normalizeH3ImageRequest(&req) == nil {
		t.Fatal("unsupported step count accepted")
	}
}
