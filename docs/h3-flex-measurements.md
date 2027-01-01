# Flex worker timing and placement, 2026-12-29 UTC

The test used the live ManifoldGen Flex queue r2w5aaxyz1bx08 directly. It did
not use customer accounts or charge site credits. All clips were 124 frames,
1344 by 768, six steps, seed 81927, no audio, MP4 H.264, inline output.
Customer jobs normally use direct upload. Do not equate these numbers with
full site latency. No GPU was pinned. The RunPod API returned to max/min 0.
The workload image was ghcr.io/lee101/h3-cog:cu130-20261031-flex-r4.
The expected manifest was sha256:75e7efdededa0a42abb1a99a12ec51d6858b3d79c7b9ea5bc42047a21f3917e0.

| Trial | Queue s | Worker wait s | Execution s | Client wall s |
|---|---:|---:|---:|---:|
| Request count, cold | 95.939 | 92.158 | 163.651 | 262.87 |
| Repeat assigned to a different cold worker | 5.039 | 95.696 | 160.027 | 166.82 |
| Queue delay, 24 download ranges | 24.222 | 99.659 | 167.877 | 193.81 |
| Identical input and worker, likely cached | 0.018 | 0 | 4.264 | 7.22 |
| Queue delay, 8 ranges, new prompt A | 151.145 | 112.617 | 183.617 | 338.66 |
| Same worker, different prompt B | 0.143 | 0 | 51.001 | 55.44 |

Worker wait is included in execution. The distinct prompt pair used the same
RTX PRO 6000 Blackwell Server Edition in EUR-IS-2. The prior four used US-PA-1.
One pair does not establish an average speedup. At $3.69 per GPU hour the last
pair cost about $0.188 and $0.052 for execution alone. All six executions
totaled $0.749. These figures exclude other billable startup, idle time, disk
and retries. Hourly billing had not posted at verification time. The first
unhealthy worker failed the registry pull and the queued request was cancelled.
A v2 registry PATCH with the read:packages token fixed it. The GraphQL key
label did not predict v2 access. Neither a registry ID nor an idle queue
constitutes a successful image pull.

## Production behavior

The server activates Flex with a two-second queue-delay scaler and no minimum.
The previous request-count scaler did not support a provider idle timeout.
The Go reaper counts accepted jobs across ten minute buckets. An ordinary
admission gets a 25-second window, three admissions across two minutes 45,
and eight across five minutes 90. Reaper checks run every five seconds and
also verify tracked jobs. The existing two-minute timer follows completed
jobs, ignores failures for this tier, and lengthens the provider timeout on
sustained completions. Neither controller raises the configured concurrency
ceiling or overrides the spend guard. A cold activation starts at 25 seconds.
A stale reaper health sample, reported unhealthy worker, queue backlog or
operator override retains the original fallback behavior. A starting worker
can receive at most 90 additional seconds beyond the default 90. This can
increase latency on slow starts. FlashBoot remains off after earlier hangs.
The original eight download ranges remain in use. The 24-range run showed
no improvement. CUDA and model precision were unchanged.

To disable adaptive Flex activation set H3_FLEX_ADAPTIVE_IDLE=0. Setting
H3_FLEX_FAL_PATIENCE=90s restores the prior hard fallback deadline. Use
the server-only release procedure with the previous binary for full rollback.
Restore the previous two Python scripts on both the checkout and /opt, then
rerun the read-only frontier service and check the adaptive timer. Never
publish a credential file or overwrite the other services' guard state.

## Longer-term placement

Inspect lanes.r2w5aaxyz1bx08.flex_plan in the private frontier snapshot.
Only benchmarked hardware is considered. A candidate can cover no more
than one GPU's throughput. Require six complete productive hours, at least
three active days, failure count at most 10% of completions and a 15% margin
after boot. At the sampled rates the $2.69/h secure card breaks even around
50 warm standard clips/h before headroom and boot. Mixed workloads need
measured throughput. The separate 60 GB disk scenarios show the minimum
billed seconds to save per cold start at 1.25 times rent, never queue time.
Review only. No volume is mounted or dedicated pod rented by this sampler.
The existing shared volume serves other models. Its contents have not been
verified as a matching Flex mirror. Do not repurpose it automatically.
