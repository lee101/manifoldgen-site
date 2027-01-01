# Private short-clip review

Run review.py under monitoring on explicit, local benchmark fixtures:

```sh
umask 077
python3 tools/qualitybench/review.py --lane sfw /private/run-id results/h3-flex-bench/fleet/ws/pika6_native_*.webm
python3 tools/qualitybench/review.py --lane unclassified /private/run-id /private/matched-audio/*.wav
```

Choose sfw, nsfw or unclassified from the actual fixture provenance.
This is not a classifier or a public search import. Use a private root
outside the web tree. Each lane gets its own new 0700 directory, playable
index.html, saved copies and index.json with SHA256, RMS, decoded peak,
rail fraction, duration, sampled visual checks and review status.
Inputs must have sound and be at most 60 seconds and 128 MiB each.
Keep lanes separate; never place this directory in static assets.
Listen and watch before approval. Quiet ambience or decoded peaks over
full scale warrant review, not automatic gain or rejection.

The Go H3 publication path can remux finished AV1/Opus clips. To verify
decoded frames and float PCM against real fixtures run from server:

```sh
H3_REMUX_FIXTURES="$PWD/../results/h3-flex-bench/fleet/ws" go test -mod=readonly -run TestH3RemuxFixtures -v .
```

This skips a second lossy encode on eligible provider results, not GPU
inference or direct RunPod publication. Preserve the ordinary encoder
fallback and both search lanes. For an API-only binary rollout on the
same host, use ./deploy.sh --server-only CANDIDATE LIVE_SHA256 CANDIDATE_SHA256
after checking the existing baseline, Go build flags, unit and libraries.
This uses socket activation and leaves R2, nginx, frontend and workers alone.
