# HerbaScan Docker stack: load-test findings and recommendations

Run date: 2026-11-19. Tool: k6 1.0.0 in Docker, scripts in `loadtest/`. Target: the local Docker Desktop stack (23.5 GiB RAM available to Docker) as shipped: `php -S` with 4 workers, database-backed sessions/cache/queue, CPU identification service, GPU digitisation services.

## Summary

| # | Finding | Evidence | Priority |
|---|---|---|---|
| 1 | Colour correction (`cc`) uses 13-15 GiB on a ~100 MP scan and restarts, losing about 1 job in 8 | 6 of 51 jobs lost across three runs; `cc` restart count 1 -> 6; peak 14.6 GiB | High |
| 2 | Lost jobs stay in `running` indefinitely | `cc_status=running` rows with an idle `cc` container, kept until I deleted them | High |
| 3 | Web tier tops out at about 83 req/s on database drivers | `read_ramp` | Medium |
| 4 | Redis sessions + cache lift that ceiling by about 45% and flatten latency | same ramp on Redis: about 120 req/s | Medium |
| 5 | The identify worker saturates at about 0.4 jobs/s | 5 VUs -> 0.35/s, 15 VUs -> 0.41/s | Medium |
| 6 | Large uploads make `queue-identification` restart repeatedly | 17 restarts in 7 min (16.5 MB scan) vs 4 in 26 min (140 KB image) | Medium |
| 7 | No healthchecks on the Laravel containers; crash loops are silent | the 60+ restart loop was found only by inspecting the container | Low |

Not found: errors under load (0% failed requests in every read run), memory growth in `app`, or any 429 from the per-user throttle (never reached).

## What was tested

| Scenario | Load | Result |
|---|---|---|
| `read_ramp` | 1 -> 200 req/s over 9 min, mix of page/data endpoints | DB ceiling about 83 req/s; p95 5.4 s at 200 req/s target |
| `read_const` steps | 30 / 45 / 60 req/s, 1 min each | p95 270 / 288 / 506 ms (DB) |
| `identify` | 1 -> 5 VUs, then 1 -> 15 VUs, 140 KB image | 97/97 and 122/122 completed; e2e p95 10.3 s and 30.6 s |
| `digitise` | 1 -> 3 VUs, 16.5 MB real scan, stops after IQC + colour correction | 10/10 finished iterations OK; 2 more jobs lost |
| `soak` (valid run) | 30 min: 32 req/s reads + 1 identify VU + 1 digitise VU | reads 0% errors; `species` p95 1.79 s (threshold 1 s failed); identify 307/307; digitise 16/18 (threshold 95% failed) |
| `read_ramp` + steps on Redis | same as above with sessions and cache on Redis | ceiling about 120 req/s; p95 122 / 125 / 131 ms at 30 / 45 / 60 req/s |

Ceilings are derived from served-versus-offered request counts of one ramp each, not measured per step. Each configuration was run once. The database steps and the Redis steps were run at different times on the same host.

## Findings and recommendations

### 1. Colour correction memory (High)

`cc` peaked at 14.6 GiB in `digitise` (3 concurrent jobs) and 13.6 GiB in the soak (1 job at a time), against 23.5 GiB for all of Docker. After each peak the container dropped to about 150 MiB and restarted. Docker reports `OOMKilled=false`, so the exact kill mechanism is unconfirmed; memory climbing and then a restart is the observed pattern. The scan decodes to 101,756,928 pixels, above Pillow's 89,478,485-pixel warning threshold (`DecompressionBombWarning` in the `cc` and identification logs). An image about twice that size would be refused outright.

Recommendations:
1. Downscale before colour correction. The detector (yolov5) resizes internally, so full resolution should not be needed for detection. Check the output quality before adopting it.
2. Set `CC_MAX_WORKERS=1` until that is done. Today it is 2, and at 3 concurrent jobs memory peaked even higher.
3. Give `cc` a memory limit in `docker-compose.yml`. Today no service has one, so a runaway `cc` can starve `ai-identification`, `iqc` and `pgsql` on a shared host.
4. Decide how to handle scans larger than Pillow's limit (explicit pixel cap, or reject with a clear message).

Verify: rerun `.\loadtest\run.ps1 -Scenario digitise` and the soak. Target is 0 lost jobs and `cc` peak memory well under its limit.

### 2. Stuck jobs have no timeout (High)

Lost jobs stayed at `cc_status=running` with the `cc` container idle, until I deleted them. I did not search the code for a reaper, only observed the behaviour. The poll endpoint therefore never returns a terminal state for those jobs.

Recommendation: a scheduled task (the `scheduler` container already exists) that marks a job `failed` when a stage has been `running` longer than a configured limit (for example, 3x the observed stage time of about 20 s for colour correction, plus margin), so the existing retry route (`/api/digitisation/jobs/{id}/retry`) can recover it.

### 3 and 4. Web tier ceiling and Redis (Medium)

| | Database | Redis |
|---|---|---|
| Ceiling (derived) | about 83 req/s | about 120 req/s |
| Served in ramp / dropped | 25,398 / 8,532 | 30,469 / 3,460 |
| p95 at 30 / 45 / 60 req/s | 270 / 288 / 506 ms | 122 / 125 / 131 ms |
| Worst request at 60 req/s | 1.27 s | 0.23 s |
| `pgsql` average CPU in the ramp | 123% | 78% |
| `app` peak CPU | 283% | 316% |

Under saturation the server queues instead of failing: p95 was about 5 s on every endpoint including `/up`, with 0% errors. The 4 PHP workers are the ceiling, and with Redis they are what limits throughput.

Recommendations:
1. Move sessions and cache to Redis. `predis` v3.7.1 is already in the image. Set `SESSION_DRIVER=redis`, `CACHE_STORE=redis`, `REDIS_CLIENT=predis` (the default `phpredis` extension is not installed) and start the `redis` profile. The `identification_database` queue connection is fixed to the database either way. The README's `composer require predis/predis` step is out of date.
2. Replace `php -S` with nginx + php-fpm (or Octane/FrankenPHP) to lift the 4-worker limit. I did not test this, so the gain is unmeasured.
3. Use these as regression thresholds: `read_const` at `-Rate 55` for the database setup, p95 < 800 ms, errors < 1%.

### 5 and 6. Identification queue (Medium)

One `queue-identification` worker completed about 0.4 jobs/s (about 24 a minute) with a 140 KB image. Extra concurrent users only lengthen the wait: end-to-end p95 was 10.3 s at 5 users and 30.6 s at 15 users. The 60 s threshold would be reached at around 30 users (estimate). Upload itself stays fast (p95 under 80 ms).

With the 16.5 MB scan, the worker exited with code 12 about every 20 s (17 restarts in 7 minutes) against 4 restarts in 26 minutes with the small image. I believe 12 is Laravel's memory-limit exit code (128 MB default), but the logs showed only startup lines, so this is not confirmed. Separately, the identification model rejects a full herbarium scan as "invalid", so those jobs fail by design.

Recommendations:
1. If exit code 12 is confirmed, raise the worker's `--memory` limit for `queue-identification`.
2. To raise throughput, run a second identification worker. The AI service allows 2 concurrent requests (`AI_MAX_CONCURRENT=2`), so the gain should be at most about 2x (estimate).
3. Tell users (or validate early) that the identify feature is for field photos, not sheet scans.

### 7. Observability (Low)

None of the Laravel containers has a healthcheck, and a crash loop with 60+ restarts raised no alert. Add healthchecks and alert on `RestartCount` growth.

## Not covered

- OCR and HerbaScan. They run only after a user submits an accepted batch, which publishes sheets into the catalogue, so I stopped digitisation after IQC and colour correction.
- Reverb (WebSockets), mobile scan, annotations, registration, admin pages, and the login throttle (5/min).
- Multiple users. Everything used one account, so per-user throttles (120/min) were never reached.
- The unexplained stalls: during both soaks every endpoint had worst-case latency of 13-20 s. I did not trace the cause.
- A Redis soak. I expect it to behave like the database soak for the colour-correction and identify issues.
- Production hardware. Numbers are for this host under Docker Desktop and will differ elsewhere.

## Reproducing

```powershell
.\loadtest\run.ps1 -Scenario smoke
.\loadtest\run.ps1 -Scenario read_ramp
.\loadtest\run.ps1 -Scenario read_const -Rate 55 -Duration 5m
.\loadtest\run.ps1 -Scenario identify -Vus 15
.\loadtest\run.ps1 -Scenario digitise      # needs loadtest/fixtures/scan_large.jpg (git-ignored)
.\loadtest\run.ps1 -Scenario soak -Rate 40 -Duration 30m
```

`loadtest/README.md` has cleanup SQL and the full results table. Two pitfalls found while building the harness are fixed in `herbascan.js`: k6 resets the cookie jar every iteration by default (`noCookiesReset: true` keeps the session), and the identify scenario must use the small image, not the scan.
