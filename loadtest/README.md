# HerbaScan load test (k6)

One script (`herbascan.js`), one wrapper (`run.ps1`). k6 runs in Docker on the compose network and hits `http://app:8000`, so nothing is exposed to the LAN. Logs in once as `test@example.com` (login is throttled 5/min) and shares the session across VUs.

## Run

```powershell
docker compose up -d                       # + --profile id for identification
.\loadtest\run.ps1 -Scenario smoke         # 1 VU, every endpoint once. Run first.
.\loadtest\run.ps1 -Scenario read_ramp     # breaking point: 1 -> 200 req/s over 9 min, aborts at >20% errors
.\loadtest\run.ps1 -Scenario read_const -Rate 40 -Duration 5m   # pass/fail at ~70% of the ceiling
.\loadtest\run.ps1 -Scenario identify      # POST /api/identify + poll, 1 -> 5 VUs
.\loadtest\run.ps1 -Scenario digitise      # POST /digitisation + poll, 1 -> 3 VUs (hits GPU services)
.\loadtest\run.ps1 -Scenario soak -Rate 30 -Duration 45m
```

`-Label redis` tags the output files for the DB-vs-Redis comparison. Exit code is k6's: 0 = thresholds passed, 99 = a threshold failed.

Outputs (git-ignored) in `loadtest/results/`: `summary-<scenario>-<label>-<ts>.json` and `stats-...csv` (per-container CPU/mem every ~3 s).

## What each scenario measures

| Scenario | Load | Key metrics / thresholds |
|---|---|---|
| smoke | 1 VU | all checks pass |
| read_ramp | arrival rate 1 -> 200/s | first step where p95 climbs / errors start. Aborts at >20% failures. |
| read_const | fixed `-Rate` | p95 < 800 ms, errors < 1% |
| identify | 1 -> 5 VUs | POST p95 < 2 s, `identify_e2e_ms` p95 < 60 s, `identify_completed` > 95% |
| digitise | 1 -> 3 VUs | upload p95 < 5 s, `digitise_iqc_cc_reached` > 95%, per-stage times in `digitise_stage_ms{stage}` |
| users | `-Users N` concurrent logged-in people, 5 steps (20-100% of N), 1 min ramp + 2 min hold each | per-level latency (`{lvl:<users>}`), errors < 1%, `species` p95 < 1 s, `user_login_ok` > 99% |
| soak | read + 1 identify VU + 1 digitise VU | errors < 1%, `species` p95 < 1 s; compare stats CSV start vs end for memory growth |

Read mix: `/up` 20%, `/species` 25%, `/species/{id}` 25%, `/home-data` 10%, `/stats-data` 10%, `/herbarium-sheets` 5% (~390 KB, ~1.2 s alone), `/labels` 5% (~480 KB). Per-endpoint numbers are in the summary via the `ep` tag.

HTTP 429 (per-user throttle, 120/min on identify and digitisation) is counted in `throttled_429`, not as a failure. One user therefore caps POSTs at about 2/s; that ceiling is itself a result.

Thresholds are starting values. After the first `read_ramp`, set `-Rate` for `read_const`/`soak` to ~70% of the highest rate that stayed within p95 < 1 s, and edit `THRESHOLDS` in `herbascan.js`.

## Concurrent users (`users`)

`.\loadtest
un.ps1 -Scenario users -Users 200 [-IdentifyPct 1] [-Label db|redis]` (~15 min). Unlike `read_*` (fixed req/s), each VU is one person: own account `k6user<VU>@loadtest.local` (created by `seed-users.php`, password `1234`), own session, a random page/data action then 3-8 s think time. `-IdentifyPct` % of actions upload the small sheet and poll (default 1; the single identify worker does ~0.4 jobs/s, so raise it only to test that queue). The answer to "how many users" is the highest `lvl` whose p95 stays under 1 s with ~0 errors. Aborts at >20% failures.

- Each VU logs in once from its own `X-Forwarded-For` to get past the 5/min/IP login throttle; this only works while `TRUSTED_PROXIES=*` (true in this Docker setup).
- Needs the ceiling in mind: reads cap near 83 req/s on DB drivers (~120 on Redis); at ~5.5 s per action, 100 users ~ 18 req/s, 400 ~ 73 req/s.
- Not modelled: static assets/browser cache, websockets, digitisation uploads (see `digitise`).
- Cleanup: `docker compose exec -T app php /tmp/seed-users.php clean` removes the accounts and their identification rows. Smoke test: `-e RAMP_S=5 -e HOLD_S=15` shortens the steps (call k6 directly).

## Fixtures

- `fixtures/sheet.jpg` (140 KB, committed): every identify upload. Do not use a full herbarium scan for identify: the model rejects it as "invalid" and the job fails by design.
- `fixtures/scan_large.jpg` (~16 MB, **git-ignored**): used only for the digitisation upload (`digitise`, and the digitise user in `soak`), because IQC, colour correction, OCR and HerbaScan cost scales with pixels. Not in the repo: copy a real original from `herbarium_digitisation/uploads/` into that path, or pass `-Fixture <file>`.

## Before a run

- Record baselines so cleanup is exact (below).
- `herbarium_digitisation/.env`: set `MAIL_MAILER=log` (local file has real SMTP creds). The scenarios do not create users, but do it anyway.
- Docker Desktop has 23 GB here; the AI service alone is ~3.5 GB and the digitisation pipeline ~3 GB.

## Cleanup

Scenarios create `identification_requests` (predictions cascade) and `extract_jobs` named `k6-<timestamp>-<vu>-<iter>` (images cascade). They also leave S3 objects in SeaweedFS and generated files under `uploads/` and `colour_correction/corrected_output/`.

```powershell
# BEFORE the run: note the baseline
docker compose exec pgsql psql -U postgres herbarium_db -c "select max(id) from identification_requests;"

# AFTER the run (replace <N> with the baseline)
docker compose exec pgsql psql -U postgres herbarium_db -c "delete from identification_requests where id > <N>;"
docker compose exec pgsql psql -U postgres herbarium_db -c "delete from extract_jobs where job_name like 'k6-%';"
```

Sessions: a request without a valid cookie creates a guest row in `sessions` (database driver). A healthy run adds almost none; thousands means the shared session broke. The script fails `redirected_reads` in that case. Remove guest rows from the run window with:

```powershell
docker compose exec pgsql psql -U postgres herbarium_db -c "delete from sessions where user_id is null and last_activity >= extract(epoch from timestamptz '<run start UTC>');"
```

Existing demo rows from `docker_test_report.md` (identification #4, sheet 502, users 5/6, annotation #1) are untouched by these filters. S3 and file leftovers are not removed by the SQL; delete the `k6-` job folders by hand, or `docker compose down -v` if the demo data is disposable.

## DB vs Redis comparison

Run `read_ramp` and `soak` once as-is (`-Label db`), then switch per `README_MASTER.md` "Redis (optional)" (`--profile redis`, `predis` in the image, `SESSION_DRIVER`/`CACHE_STORE=redis`, restart `app` and queue containers) and rerun with `-Label redis`. `composer require predis/predis` edits `composer.json`/`composer.lock`; do it on a throwaway branch and revert. The `identification_database` queue connection stays on Postgres either way.

## Results

| Run | Label | Ceiling (req/s, p95 < 1 s) | First bottleneck | Notes |
|---|---|---|---|---|
| read_ramp | db (2026-11-19, 4 PHP workers) | ~75-85 sustained (derived from served vs offered; no per-step p95 yet) | Both `app` (peak 283% CPU) and `pgsql` (peak 239%) near saturation; memory flat | 0% errors even saturated: requests queue instead of failing. p95 5.3 s at 200 req/s target, every endpoint incl. `/up` (head-of-line blocking on 4 workers). 8.5k of 33.9k offered iterations dropped. A 100 req/s constant run served 77/s, p95 4.1 s. |
| read_const steps | db | 30 req/s: p95 270 ms; 45: 288 ms; 60: 506 ms (3 dropped, max 1.27 s) | knee between 60 and ~77 req/s | use `-Rate 55` for pass/fail runs (~70% of ceiling) |
| read_ramp | redis (sessions + cache on Redis/predis, queue still DB) | ~120 req/s derived (vs ~83 on DB, about +45%); served 30,469 of 33,930 offered (DB: 25,398), dropped 3,460 (DB: 8,532); p95 at the 200 req/s target 3.4 s (DB: 5.4 s) | PHP workers: `app` peaked 316% CPU (4 workers); `pgsql` avg CPU fell 123% -> 78%, `redis` peak 36% | single run each, not repeated; DB steps were measured earlier on the same stack so host state differs slightly |
| read_const steps | redis | 30 req/s p95 122 ms; 45: 125 ms; 60: 131 ms (DB: 270 / 288 / 506 ms); no dropped iterations, max 228 ms at 60 (DB: 3 dropped, max 1.27 s) | n/a | per-endpoint p95 stays flat: `species` 44-48 ms, `herbarium_sheets` 124-144 ms |
| identify | db (2026-11-19, 1 -> 5 VUs, 4.5 min, small image) | 97/97 completed; 0.35 jobs/s; POST p95 76 ms; e2e avg 7.0 s, p95 10.3 s, max 10.3 s | not reached: 5 VUs is below saturation (serial single worker, ~2 s per job => ~0.5 jobs/s ceiling, estimated) | no 429s, no retries/errors in queue log. e2e grows with VU count because jobs queue. Try 10-20 VUs to find the queue knee. |
| identify | db (15 VUs) | 122/122 completed; 0.41 jobs/s; POST p95 79 ms; e2e avg 19.2 s, p95 30.6 s, max 32.7 s | single queue worker saturated at ~0.4 jobs/s (~24/min); extra VUs just queue | e2e would pass 60 s at ~30 VUs (estimate) |
| digitise | db (1 -> 3 VUs, 16.5 MB scan, stops at IQC + CC) | 10/10 finished iterations reached IQC + CC; upload p95 2.05 s; IQC ~5 s, CC ~20 s each | **CC memory**: peaked 14.6 GiB (of 23.5 GiB Docker) at 3 concurrent ~100 MP images, then the `cc` container restarted | 2 of 12 jobs lost: stuck `cc_status=running` forever (no timeout/reaper in Laravel). Pillow DecompressionBombWarning on the scan (101.7 MP). OCR/HerbaScan not covered (need a user submit that publishes sheets). |
| soak | db (30 min: 32 req/s reads + 1 identify VU (small image) + 1 digitise VU (16.5 MB scan)) | reads 58,309 req, 0% errors, 0 redirects, 828 dropped (1.4%); `species` p95 1.79 s (**threshold <1 s failed**), worst request 13.9 s; identify 307/307 completed, e2e avg 4.9 s p95 8.0 s; digitise 16/18 reached IQC+CC (**89%, threshold >95% failed**) | `cc` (colour correction) memory; also latency stalls of 13-20 s on every endpoint | `cc` restarted twice during this run (1 digitise VU, 1 job at a time); 2 of 18 jobs lost at `cc_status=running`. `queue-identification` restarted 4 times in ~26 min with the small image vs 17 in 7 min with the 16.5 MB scan (the first, invalid soak). `app` memory flat (188 -> 212 MiB). The harness killed the PowerShell wrapper at low host memory; k6 itself finished, so the summary is complete but the `docker stats` CSV stops at minute 25. An earlier soak with a first-attempt fixture mistake (identify uploaded the scan, rejected as "invalid") is not counted. |
| users | redis (2026-11-29, `-Users 300`, 5 steps of 60/120/180/240/300 users, 15 min, think time 3-8 s, 1% identify) | 29,574 requests (31.8 req/s avg), **0% failed**, 0 redirects, 300/300 logins OK. p95 by level: 60 users 126 ms, 120: 132 ms, 180: 208 ms, 240: 255 ms, 300: 337 ms (worst request 835 ms at 300). Identify 251/251 completed, e2e avg 19.4 s, p95 41.4 s, max 49.1 s | not reached: p95 still rising gently at 300 users. `app` peaked 314% CPU (4 PHP workers), `pgsql` 184%, `redis` 34%, `app` memory flat (138 MiB). Identify worker is the tight spot | single run; Redis sessions/cache, queue on DB; browser assets and websockets not modelled. Next: `-Users 600` to find the ceiling |
