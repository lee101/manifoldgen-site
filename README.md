# ManifoldGen

## API key administration

User API keys use the recognizable `sk-mg-` prefix. Run `gitleaks detect --config .gitleaks.toml` locally or add that command to CI to catch committed keys. GitHub Secret Scanning does not automatically recognize private formats; the `sk-` prefix helps generic detectors, while the included Gitleaks rule is the enforceable project check.

Set `MANIFOLD_ADMIN_API_KEY` only in the server environment. It is a separate `sk-mg-admin-...` credential and is never returned by the API. An administrator can mint an email-backed account key or invalidate its previous key:

```bash
curl -X POST https://manifoldgen.com/api/admin/api-keys \
  -H "Authorization: Bearer $MANIFOLD_ADMIN_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"email":"leepenkman@gmail.com"}'

curl -X POST https://manifoldgen.com/api/admin/api-keys/rotate \
  -H "Authorization: Bearer $MANIFOLD_ADMIN_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"email":"leepenkman@gmail.com"}'
```

The rotate endpoint returns the replacement once and immediately invalidates the old user key.

Dark-mode AI video studio at [manifoldgen.com](https://manifoldgen.com).

## MCP and Codex skill

The hosted Streamable HTTP MCP endpoint is `https://manifoldgen.com/api/mcp`.
It exposes pricing, semantic media search, credit-backed generation, and durable
job retrieval using the same `MANIFOLDGEN_API_KEY` as the REST API. This
repository includes a project MCP configuration, and Codex Infinity bundles a
`manifoldgen-platform` system skill with repository and spend-safety guidance.
See [the MCP and skill guide](docs/manifoldgen-mcp-and-skill.md).

## Local checks

Install the tracked Git hooks once with `make hooks`. Commits run fast Go
format/tests and frontend type checks. Pushes that touch frontend or browser-gate
files additionally run the fast mocked Studio browser suite; server-only and
docs-only pushes skip Chromium. The GPU/WebGL export benchmarks remain in the
full browser suite run by CI. Use `make check-fast` or `make verify` to run
those fast gates manually; `make test-studio-full` runs the complete browser
suite. Hook browser tests use two workers by default; override that with
`PLAYWRIGHT_WORKERS=1` (or another small value).

Headless tests use software WebGL and prefer installed Chrome on this host.
`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` overrides the binary. WebCodecs frame
hashes are browser-dependent: the Chrome 159 software fixture was produced
by the original renderer at `5a89c737`, not by blessing the current output.
Verify a new browser against that reference before adding another fixture.

Translation coverage is separate from publication. In `frontend/`, run
`bun scripts/i18n-extract.ts --check` to detect source changes, then
`bun scripts/i18n-check.ts` to check coverage, scripts, stale copy, English
echoes, decimal prices and API identifiers. These are mechanical checks,
not a native-speaker review. The production articles use locally generated
Argos translations with manual edits. To hold a translation for review,
add a route and its language codes to `translations/pending-review.json`,
for example `{"/blog/example":["de"]}`. The export omits that variant from
navigation and hreflang. After the localized export, run
`node tests/e2e/localized-export.cjs` to check the blog and a guide in all
languages in Chromium. Additional article paths are accepted as arguments.

To bypass only the pre-push browser suite once, run
`MANIFOLDGEN_SKIP_HOOK_E2E=1 git push`. To keep it disabled in this checkout,
run `git config hooks.manifoldgen.skipE2E true`; set the value to `false` to
turn it back on. Fast formatting, Go, and TypeScript checks still run.

Built on the same Go fasthttp + Postgres + Stripe stack as CuteDSL / app.nz,
focused on H3 video (app.nz cogs) with optional omniserve-native LTX.

## Stack

| layer | tech |
| --- | --- |
| API | Go + fasthttp (`server/`) |
| DB | Postgres (`users`, `video_jobs`, Stripe cols) |
| Billing | Stripe checkout + webhook, prepaid credits + monthly/annual |
| Video | `h3_video` via `APPNZ_*` (estimated up front, settled from actual compute) |
| Lofi loop video | `lofi_loop` — cover art, parallax motion, audio visualizer, loop mux (`server/lofiloop`, `cmd/makevideo`, `../lowfi-cli`) |
| UI | Next.js dark full-bleed studio, settings cog, prompt box |

## Quick start

```bash
cp .env.example .env
# create postgres role/db manifoldgen
make install
make server      # :8116
make frontend    # plain-HTTP Next dev on http://localhost:3006, proxies /api → :8116

# Build the exported frontend and run the Go server against it:
cd frontend && NEXT_OUTPUT=export bun run build && cd ../server
PORT=8116 DIST_DIR=../frontend/out go run .

# Local dev (HTTPS, self-signed cert): https://manifoldgen.local:3006/
make dev         # proxies API calls to production
# To exercise the local API over HTTPS instead:
MANIFOLDGEN_API_ORIGIN=http://localhost:8116 make dev

# Restart the HTTPS frontend cleanly, killing anything currently listening on :3006:
fuser -k 3006/tcp 2>/dev/null || true; make dev
# Restart HTTPS dev with the local Go API as well (Go API listens on :8116):
fuser -k 3006/tcp 2>/dev/null || true; fuser -k 8116/tcp 2>/dev/null || true; \
  (cd server && go build -o manifoldgen-server . && PORT=8116 DIST_DIR=../frontend/out ./manifoldgen-server) & \
  MANIFOLDGEN_API_ORIGIN=http://localhost:8116 make dev
```

The exported build serves the static site and API from the Go process at
`http://localhost:8116`. Run the frontend and server in separate terminals if
you want hot reload during UI development; use the exported build workflow
when testing server-side static files, localized routes, or production-like
serving.

Production-backed HTTPS dev keeps its browser login separate from the local API login.

For the friendly local hostname, add this once to `/etc/hosts`:

```text
127.0.0.1 manifoldgen.local
```

The HTTPS command creates a short-lived self-signed certificate in `.local-certs/`.
Accept the browser warning locally, or replace the generated files with a trusted
certificate from `mkcert`.

## Pricing

H3 settles from measured RunPod execution seconds with `h3DownstreamMarkupPercent = 95`,
giving a 49% gross margin before cold-start and idle overhead. The minimum video charge is $0.10.
The customer-facing estimate uses a measured 5-second native baseline and scales
with output duration, steps, and size; the final job response reports actual cost.

Override with `H3_VIDEO_PRICE_USD_PER_GPU_HOUR`.

## Email drip + SES

Onboarding drip lives in `emails/` (same pattern as Netwrck). From address defaults
to `lee.penkman@netwrck.com` via shared AWS SES SMTP env:

```bash
AWS_REGION=us-east-1
AWS_SMTP_USERNAME=...
AWS_SMTP_PASSWORD=...
SES_FROM_EMAIL=lee.penkman@netwrck.com
SES_FROM_NAME=ManifoldGen
```

Password reset: `POST /api/auth/forgot-password` → email link → `/account?reset_token=...`
→ `POST /api/auth/reset-password`. Set `EMAIL_DEBUG_RESET_TOKEN=true` in DEV to return
the token in the API response for local testing.

## Gallery seed

```bash
# Publish existing demos + remux LTX onto manifoldgenstatic, then gobed reindex
python scripts/publish_gallery_videos.py

# Local accelerated H3 on the host 5090 (bypasses RunPod quota)
# Temporarily frees VRAM if needed, then:
python scripts/gen_gallery_local.py --count 3
python scripts/gen_gallery_local.py \
  --prompts scripts/prompts/manifold-gallery-100k.jsonl \
  --count 5000 --shuffle-seed 20260810 --stop-when-done
python scripts/gen_gallery_local.py --stop

# Queue via API (app.nz, or H3_LOCAL_COG_URL when set)
python scripts/backfill_seed.py --images 0 --videos 8
```

## Gallery art farm

The public image catalog is generated from a deterministic, family-safe prompt
set and is safe to resume on any machine sharing the database and R2 bucket.
The renderer stops before its local spool falls below the configured free-space
floor. Publish before indexing so every searchable image is immediately CDN
loadable; run moderation continuously in a second process.

```bash
# Optional prompt augmentation. This downloads prompt text only and
# they reach an image worker.
python3 scripts/import_prompt_sources.py \
  --out scripts/prompts/manifold-gallery-augmented.jsonl

python3 scripts/build_gallery_catalog.py --kind image --count 100000 --seed 20260810 \
  --out scripts/prompts/manifold-gallery-100k.jsonl
nice -n 19 python3 scripts/generate_gallery_art.py \
  --prompts scripts/prompts/manifold-gallery-100k.jsonl --limit 500 \
  --images-dir /sdb-disk/manifoldgen-images \
  --mixed-aspect --webp-quality 85 --low-priority --upload-r2 --min-free-gib 80 \
  --moderate-before-index --reindex-after

# Motion-specific catalog for bounded, resumable API video batches
python3 scripts/build_gallery_catalog.py --kind video --count 10000 --seed 20260810 \
  --out scripts/prompts/manifold-gallery-videos-10k.jsonl
python3 scripts/backfill_seed.py --images 0 --videos 8 \
  --video-prompts scripts/prompts/manifold-gallery-videos-10k.jsonl
```

The scripts are deliberately bounded by `--limit`; schedule repeated batches
after confirming the first set looks good. Unclassified files are held out of
semantic search and the public gallery, NSFW content stays out of the public
gallery, and prompts describing children never enter either semantic index.
Multiple local workers can safely share the same database:
each prompt is protected by a PostgreSQL advisory claim, so DAISY, Leetop, and
the production GPU can consume different slices without duplicate renders.
Catalog rows carry a deterministic mix of square, portrait, and landscape
dimensions; older prompt files can opt into the same mix with
`--mixed-aspect`. Catalog rows are deterministically shuffled across subject, style, light,
palette, motion, camera, and sound axes, so small batches remain visually
varied. Video queueing skips prompts that are already queued, running, or
completed.

Gallery CDN: `https://manifoldgenstatic.manifoldgen.com/gallery/videos/…`

When RunPod `workersMax` quota is hit, set `H3_LOCAL_COG_URL=http://127.0.0.1:18089`
after `gen_gallery_local.py` has started the cog.

The two direct H3 endpoints follow `config/runpod-h3.json`: zero minimum
workers, one worker per queued request up to each endpoint's cap, five-second
idle shutdown, FlashBoot, a bounded one-hour execution window, and
`/src/rp_handler.py` as the native queue handler. Do not run the Cog
HTTP command on a queue endpoint; provider cancellation can mark that wrapper
canceled while its inner prediction continues consuming a GPU.

Deploy an H3 image with the checked-in endpoint contract:

```bash
# Prints the image, templates, worker limits, and allowed GPU pools.
python3 scripts/deploy-h3-runpod.py

# Refuses active queues, drains warm workers, updates both templates, then
# leaves endpoints paused for request-time activation. RUNPOD_API_KEY must be set.
python3 scripts/deploy-h3-runpod.py --apply
```

The worker drain is required: changing a RunPod template does not replace an
already warm process. Face refinement is production-tested on L40S and H100;
A40 is excluded because its ComfyUI child exited during the second H3 pass.

H3 outputs are encoded with GPU AV1 by default and uploaded directly from the
worker to a unique, short-lived R2 PUT target. RunPod returns metadata rather
than base64 video, which avoids holding several copies of a large result in the
worker and Go server heaps. The CPU SVT fallback is capped at eight logical
processors after 2K stress testing. Studio's on-device exporter keeps requested
2K/4K output when WebCodecs exposes hardware encoding and safely caps all
software-only codecs to 1080p. Detailed codec timings and quality measurements
live in the sibling `h3-cog/experiments/codec-bench` report.

`gen_gallery_local.py --prompts` accepts JSONL rows with `prompt`, optional
`slug`, and optional `seed`, or one plain prompt per line. Catalog IDs are
deterministic, completed rows are skipped on resume, temporary WebMs are removed
after R2 upload, and `--stop-when-done` releases the local GPU worker. Keep large
batches on the local generator unless their RunPod budget has been explicitly
approved; at the current measured H3 runtime, 5,000 serverless clips would cost
roughly thousands of US dollars before storage and egress.

## Video restyle

`video_restyle` supports Wan 2.2 video-to-video controls and ordered H3-style
image/video/audio references. Ordinary restyle requests prefer the private app.nz/RunPod template
from `VIDEO_RESTYLE_APPNZ_MODEL_ID` (or `VIDEO_RESTYLE_APPNZ_TEMPLATE`); failed submissions or worker executions move
to the standby queue without changing the public job ID. Standby costs are settled
with a 20% multiplier. Configure the private endpoint from
`config/runpod-video-restyle.json`: zero minimum workers, 30-second idle scale-down,
FlashBoot, and shared cached weights keep idle spend at zero without mixing the Wan
weights into the warm 32 GB H3 process.

Wan Animate uses the exact FAL Move/Replace contracts:

```json
{
  "service": "video_restyle",
  "model": "wan-animate-2",
  "animation_mode": "replace",
  "video_url": "https://cdn.example/driving.mp4",
  "image_url": "https://cdn.example/character.png",
  "resolution": "580p",
  "num_steps": 20
}
```

`move` animates the complete reference image and keeps its setting. `replace`
keeps the driving video's scene and substitutes its performer. Known image
extensions are rejected for `video_url` before a paid job is queued.

## Video background removal

`video_background_removal` accepts a public source URL up to 30 seconds and
returns a durable transparent VP9 WebM job. The API submits to
`VIDEO_BACKGROUND_RUNPOD_ENDPOINT_ID` first. Two submission/status failures
open a 90-second circuit; only then (or when the private endpoint is not
configured) does the same public job move to the FAL BRIA standby queue.

The GPU worker and endpoint definition live in the sibling `omniserve-native`
repository. Manifold submits its explicit `video-matting` workload and retains
only durable product-job identity, billing, presigned uploads, circuit breaking,
and FAL standby. OmniServe keeps source RGB pixels and infers only the recurrent
alpha field; it also provides content-addressed cache locking and a generic
native queue shared with other workload kinds. The compatibility command
`scripts/deploy-video-background-runpod.sh` delegates to OmniServe; set
`OMNISERVE_NATIVE_ROOT` when the repositories are not adjacent. Netwrck can
retain its existing $0.10/second customer price by setting
`VIDEO_BACKGROUND_REMOVAL_RATE_USD_PER_SECOND=0.10` on the ManifoldGen service
account used by that route.

The serverless endpoint uses request-count scaling with one worker per queued or
active job, a three-worker ceiling, and zero minimum workers. This avoids
queue-delay overscaling during a long cold start while preserving bounded
parallel throughput.

## Deploy

See `deploy/manifoldgen.service` and `deploy/nginx-manifoldgen.conf`.
`./deploy.sh` installs the server binary, syncs `frontend/out`, and rsyncs `emails/`.

Deploy complete Next exports together, not individual pages: mixed build IDs
make Next fall back to document navigation at the Flight URL. The nginx
vhost redirects those document requests to clean routes while preserving
`RSC: 1` fetches. Its HTML existence check assumes the default install root.
Full local installs run `node frontend/tests/e2e/export-navigation.cjs` after
deployment. The check simulates a stale tab in Chromium; set `SITE_URL` to
test another nginx origin and `CHROME_BIN` to override Chrome.
Set `DIST_DIR` to `frontend/out` after `NEXT_OUTPUT=export bun run build`.

Before publishing, `python3 scripts/check_site_links.py frontend/out` checks
exported anchors (including localized pages) for missing destinations and
Flight links. Full installs also require the host's Python `blc` CLI with
`--json` support. The live crawl covers internal links from / and /tools;
rerun it with `bash scripts/check-live-links.sh https://manifoldgen.com`.

Production monitoring is managed separately from the public application.

## Visualbench

Desktop + mobile screenshots live in `visualbench/`.

```bash
cd frontend && bun run dev -- --port 3219
# other terminal
VISUALBENCH_BASE_URL=http://127.0.0.1:3219 node visualbench/capture-studio.cjs

# Capture only the gallery-to-Studio handoff at desktop and mobile sizes.
VISUALBENCH_BASE_URL=http://127.0.0.1:3219 VISUALBENCH_GALLERY_ONLY=1 \
  node visualbench/capture-studio.cjs
```

## CI

Every pull request and push to `main` runs secret scanning, Go module/format/vet/race/build checks, a production frontend build (including TypeScript validation), and mocked Playwright coverage for the Studio and API docs. Browser traces and reports are retained for seven days on failure.

Run the closest checks locally with:

```bash
(cd server && go vet ./... && go test -race ./... && go build ./...)
(cd frontend && bun run build && bunx playwright test tests/e2e/studio-media.spec.js tests/e2e/api-pricing.spec.js)
```

## Worker job logs (private bucket)

Every RunPod job ships its log (inputs, ComfyUI output, errors, also on failure/timeout) to the private R2 bucket `private`.
The server presigns a PUT per job (`_log_upload_url`, `attachH3JobLogTarget` in `server/video.go`; `H3_LOG_BUCKET`/`H3_LOG_PREFIX`
override, `H3_LOG_BUCKET=` disables) and the worker uploads it from `finally` (`h3-cog-flex/h3_joblog.py`; no worker credentials).
Layout: `manifoldgen-site/h3-flex-logs/YYYY/MM/DD/<uuid>.log.gz`. On the 1st/15th `scripts/h3_log_rollup.py` (timer in `deploy/`)
archives days older than 14 into `archive/<first>_<last>.tar.gz` + an index of job id/status/error. Logs contain prompts: keep the bucket private.
Other sites copy `scripts/shared/runpod_joblog.py` next to their handler: `runpod_joblog.wrap(handler, "site/service")`.
