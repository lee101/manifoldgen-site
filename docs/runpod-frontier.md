# Cloud placement and billing, 2026-12-12

## What is live

- The sampler now also reads optional private `origins.json` beside
  `frontier.json`. Each named origin has a reviewed public `repo`, full
  40-character `revision`, `verified: true`, and explicit `endpoints` IDs.
  Only the four retired Wan consumers are configured. One endpoint name is
  duplicated on the account: never bind or detach by display name.
- `origin_review` recommends Hugging Face for idle, reproducible artifacts.
  Missing endpoint IDs or unverified origins require review, not deletion.
  Activity without timings returns `measure`. For a measured origin, set
  `measurements.r2` and/or `measurements.volume` with `monthly_usd` and
  `saved_billed_seconds` versus fetching directly from the pinned origin.
  Include all persistent costs, including any required intermediate copy.
  Promotion needs three active days and estimated billable savings at
  least 1.25x rent. Choose the largest net saving, capped by total spend.
  Results are upper bounds, not provisioning or deletion authority.
- Only the reviewed upstream Wan model is public and reproducible by
  default. The custom FP8 cache has separate checksums. See
  `config/wan-animate-cold.json` and `scripts/wan_cold.py`. Do not assume a
  re-quantization is byte-identical. A missing cache is not approval to
  rebuild it on a paid GPU or to unblock retired endpoints.

- The managed endpoint and spend controls use https://api.runpod.io/v2/openapi.json.
  The inference queue stays on https://api.runpod.ai/v2. A queue endpoint using
  REQUEST_COUNT cannot take an idleTimeout; H3 still has an application reaper.
  Write only the worker fields being changed. Do not replay failed writes through
  GraphQL. Do not treat a missing page or missing bill as zero usage.
- The endpoint-level bill is **billing/serverless**, not billing/endpoints.
  RunPod serverlessId, startTime and totalAmount must be preserved. The guard
  retains caps during a request failure. The OmniServe ledger also limits the
  lifetime of billed/estimated factors. The two copies of runpod_control.py
  (scripts here and app-site/monitoring) must stay byte-identical.
- manifoldgen-runpod-frontier.timer runs twice an hour. Its service only issues
  GET requests. It publishes a private atomic file under
  /var/lib/manifoldgen-runpod-guard/frontier.json. No GPU, volume, agent call,
  model input, output, provider credential or customer prompt is needed to
  consume the snapshot. Quotes are a ceiling/floor comparison, not reservations.
- App.nz Cog and Comfy automatic placement samples the **least** busy of three
  100 s windows before renting a new pod. The test with 300 simultaneous arrivals
  stays serverless, as does one long job. A new rental needs a secure fallback
  quote and a price advantage over the cheapest available eligible serverless
  pool, including 10% headroom and startup amortized over 30 minutes. The steady
  test promotes at 70% utilization with a 100 s boot but not a 1000 s boot.
  An existing pod uses the five-minute rate with a lower exit threshold, without
  paying for startup again. Forced tiers, local headroom, dedicated pins, explicit
  queue overrides, credit checks, image compatibility and user pricing stay intact.
  The policy estimates utilization, not measured cross-GPU throughput. It can
  miss opportunities for long, irregular jobs or when community is much cheaper.
- APPNZ_GPU_FRONTIER_FILE overrides the snapshot path. A missing/expired (>1h)
  snapshot falls back to the previous thresholds with the burst check. Setting
  APPNZ_ROUTE_PROMOTE_UTIL or APPNZ_ROUTE_DEMOTE_UTIL explicitly bypasses quote
  tuning. A live snapshot missing a quote cannot promote a cold rental.
- Per-endpoint review uses six **complete** hourly buckets including zeros.
  A sustained 15% margin over the cheapest eligible dedicated quote plus boot
  flags review, not a purchase. ManifoldGen does not automatically lease a new
  H3 pod, switch models or rewrite the H3 GPU pool. Only compatible, previously
  benchmarked GPUs appear in the H3 cost-per-clip list.
- Batch is opt-in per RUNPOD_BATCH_ENDPOINTS. Only use it for delay-tolerant
  lanes with a confirmed price. A request ID is collected while still in DRAFT;
  only a confirmed unstarted cancellation permits /run fallback. Leave at least
  15 s between batch patience and the Flex fallback, plus room for queue delay.
  Image requests bypass this path. Provider job IDs are durable; the optional
  queue promotion timer is process-local. Tests exercised contention; a real
  one-request draft was listed then cancelled without finalization or execution.
  See https://docs.runpod.io/serverless/batch-jobs.

## Storage

R2 remains canonical. For an optional cache, count cold starts and multiply by
a separately measured reduction in **billed** seconds and historical dollars per
second. Cap the benefit by actual spend, normalize 28 days to 30 and compare with
the full allocated volume cost. Require at least three successful days and
1.25x rent to enter, 0.8x to retain. This is an upper bound, not a saving.
Cold-start duration or queue delay alone is not a transfer measurement.
A cache can limit data centers or add slower reads; validate the same hardware,
worker image and quality profile before enabling a binding.

Only an existing, verified H3 mirror is eligible. To enable this for an owned
app.nz Cog, pass --bindings /private/bindings.json to runpod_frontier.py and
set APPNZ_ADAPTIVE_H3_CACHE=1 on the app backend. Each object key is the exact
deployment ID; fields are image (immutable /h3-cog@sha256: digest), volume
(approved volume ID), args (exact trimmed serverless args), endpoints (list of
the deployment's provider IDs, including previous rotations), verified (boolean)
and saved_billed_seconds (measured positive number). Never put credentials in
this file. No bindings were enabled in this rollout. Existing explicit volume
settings win. Removing a binding reverts the optional mount at next endpoint
resolution. **Detaching does not release storage charges.**

An archive review requires 28 billed days, no attached pod, no enabled
consumer and no recent endpoint charges. Check all owners, paused endpoints
and private dependencies, copy to a private bucket, compare full manifests,
checksums and symlinks, and test recovery per runpod-volume-archive.md. A
separate, approved operation is required to detach and release a volume.
No automatic data deletion. No usage of a shared volume is inferred from an
idle endpoint alone.

## Measurements

Provider invoices for Nov 14 through Dec 11 UTC (28 complete days) were
$109.056 direct pods, $3.6246 serverless and $23.1236 network storage. These
are account totals, not a site allocation or the cost of this rollout. Four
past pods accounted for $102.15. No direct pods were running at inspection.
A separate rolling query including partial Dec 12 instead of Nov 14 returned
$109.056 / $3.283 / $22.727. Always compare like intervals.

H3 Flex: zero completed jobs in the complete window. Estimated warm 5 s native
cost from results/h3-flex-bench/fleet timings and live serverless prices:
$0.054-0.056 on eligible RTX PRO 6000, $0.150 on H100. Excludes starts,
retries, idle and storage. No new GPU render. YuE quality: 80 completions,
3 failures, 92 starts and 737 total cold seconds. Neither warrants a new pod.
100 GB high-performance Wan storage is $14/30 days, not $7; disabled consumers
and no matching archive manifest. Keep until verified. 150 GB standard is
$10.50/30 days, shared with an enabled LTX lane. Both remain intact.

## Validation and recovery

Run through monitoring/run_agent.py. From scripts, run pytest on
test_runpod_cost_guard.py, test_runpod_adaptive_idle.py, test_runpod_frontier.py
and test_h3_endpoint_monitor.py. Run runpod_frontier.py --out /private/test.json
with a read-capable key for a fresh report. Never use the active state path for
a dry run of the cost guard. Run go test ./... in server and its nested
third_party/runpodbroker module. Also test app-site's GPU router, reaper,
serverless, monitoring, and OmniServe frontier suites.

Install the service and timer in deploy/ under /etc/systemd/system and enable
the timer after a successful oneshot. Disable just this timer to stop the
sampler, not the spend guard. Service installations must include
runpod_control.py, runpod_cost_guard.py, runpod_adaptive_idle.py and
runpod_frontier.py together. For backend-only releases preserve current static
files and service environment, keep a rollback copy, and allow at least the
app-site/scripts/deploy-appnz.sh 60-second startup window for app.nz.
