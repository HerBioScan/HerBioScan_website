# Patches

## 2026-10-16 — Move segmented-artifact persistence off the HerbaScan callback request

### Symptom

- Browser showed a 504 / "connection aborted" that persisted even after F5.
- HerbaScan callbacks appeared to "fail" even though job_id and bearer token matched.
- `/digitisation1` would not visibly finish — it looked stuck and unleavable.

### Root cause

`DigitisationJobCallbackController::status()` handles HerbaScan's completion
callback. On `status === completed` it used to call
`DigitisationOutputArtifactService::persistSegmentedImagesFromCallback()`
**synchronously, inside the callback request** — looping over every segmented
output image (50+ on a typical batch) and doing one HTTP download + one
storage `put()` per image, one at a time.

For jobs with enough images, that loop ran past PHP's `max_execution_time`
(60s on this install) and the request was killed mid-loop:

```
local.ERROR: Maximum execution time of 60 seconds exceeded
  ... vendor/guzzlehttp/guzzle/src/Handler/CurlFactory.php:991
```

Because the request died, HerbaScan never got its `200 OK` and retried the
same callback — which ran the same slow loop again, fataled again, retried
again. Each retry held an Apache worker for up to 60s. Enough of these
stacking up is what produced the 504s on unrelated requests (including a
plain page refresh) and the appearance that `/digitisation1`'s poll loop
would never resolve — it genuinely couldn't, until all images finally landed
across several retries (~8 minutes in the log that confirmed this).

Token/job-id checks were never the problem — `VerifyCallbackToken` and the
`external_job_id` lookup both passed every time; the handler just didn't
finish before something downstream gave up on it.

### Fix

Moved the artifact-downloading loop into a queued job instead of running it
inline:

- **New:** `app/Jobs/PersistSegmentedArtifactsJob.php` — wraps
  `DigitisationOutputArtifactService::persistSegmentedImagesFromCallback()`,
  `tries = 3`, `backoff = 30`.
- **Changed:** `app/Http/Controllers/Api/DigitisationJobCallbackController.php`
  — `status()` now dispatches `PersistSegmentedArtifactsJob::dispatch($job->getKey(), $artifactsToProcess)->onQueue('default')`
  instead of calling the service directly. The callback response returns
  `200 OK` immediately; the downloads happen in the background.

This mirrors the pattern already used for colour-correction and IQC
(`DispatchColourCorrectionJob`, `DispatchImageQualityCheckJob`) — both of
those were already queued for the same reason (slow outbound HTTP calls
don't belong inside a request/response cycle).

### Verification

- `php -l` on both touched files — clean.
- `DigitisationOutputArtifactServiceTest` (unit) — still passes; the service
  method itself is unchanged, only how it's invoked changed.
- `DigitisationJobCallbackPersistenceTest` (feature) — still passes. Tests
  run with `QUEUE_CONNECTION=sync` (see `phpunit.xml`), so the job executes
  inline during the test and the assertions see the same end state they did
  before.
- **Action needed in dev:** the `queue:work --queue=iqc,cc,default` process
  must be restarted to load the new `PersistSegmentedArtifactsJob` class —
  a running worker won't pick up a job class added after it started. Restart
  via `start-dev.ps1` or `composer run dev`.

### Not changed (flagged, not fixed)

`resources/js/pages/user/digitisation1.tsx`'s poll loop (`useEffect` around
line 2180) has no circuit breaker if `GET .../ocr-results` itself keeps
failing/504ing — `shouldContinue` stays `true` whenever the fetch returns
`null`, so it retries every 4s indefinitely with no backoff and no
"give up" state. This fix removes the main thing that was making that
endpoint slow/unreliable, but the loop itself is still not resilient to a
genuinely dead backend. Worth hardening separately if it recurs.

---

## How the queue system works in this project

Laravel's queue is just a to-do list with workers pulling off it. A
"job" (a PHP class with a `handle()` method) gets `dispatch()`ed, which
serializes it and drops a row describing it into a queue backend. Something
else — a **worker** process — has to be *running continuously*, pulling rows
off and calling `handle()` on them. If no worker is running, dispatched jobs
just sit there and do nothing, forever (or until a worker finally starts).

### The two drivers this project actually uses

**`sync`** (used only in tests — `QUEUE_CONNECTION=sync` in `phpunit.xml`)
Not a queue at all. `Job::dispatch()` calls `handle()` immediately, in the
same request/process, before `dispatch()` even returns. No table, no worker,
no delay — which is exactly why it's used for tests: assertions can check
the result right after `dispatch()` without needing a worker running
alongside the test. The downside (and the reason prod/dev doesn't use it) is
it defeats the entire point of queuing: the caller is still blocked until
the job finishes, so a slow job is just as slow as if you'd never queued it.

**`database`** (used everywhere else — `.env` has `QUEUE_CONNECTION=database`)
Real async queuing, backed by two tables (`database/migrations/..._create_jobs_table.php`):

- **`jobs`** — one row per pending job: serialized payload, which named
  queue it's on, `attempts`, `available_at` (when it's eligible to run —
  used for delayed/backoff retries), `reserved_at` (set while a worker has
  it checked out, so two workers can't grab the same row).
- **`failed_jobs`** — a job lands here once it's exhausted its `tries` and
  still throws. It stays here until someone inspects/retries/deletes it
  (`php artisan queue:failed`, `queue:retry`, `queue:forget`) — nothing
  cleans this table automatically.

A **worker** (`php artisan queue:work`) is a long-running PHP process in its
own terminal/window — nothing to do with `php artisan serve`. It polls the
`jobs` table, picks up the next available row for the queue name(s) it was
told to watch, runs `handle()`, and on success deletes the row. On an
exception, it either reschedules (if `attempts < tries`, waiting `$backoff`
seconds) or moves the row to `failed_jobs` (if `tries` exhausted) and calls
the job's `failed()` method if it defined one.

**`retry_after`** (90s on this install, `config/queue.php`) is a dead-man's
switch: if a worker checks out a job and then dies/crashes without
finishing, the row would otherwise stay "reserved" forever. After
`retry_after` seconds with no completion, the queue considers that worker
dead and makes the row available again. This is also why a job that
legitimately takes longer than `retry_after` can get **run twice
concurrently** by two different workers — not a concern for
`PersistSegmentedArtifactsJob` since the underlying `firstOrNew()` +
`isStored()` check in `DigitisationOutputArtifactService` is already
idempotent (a second run just skips images already marked `stored`).

### Why this project runs *multiple* workers, on different queues

A single `queue:work` processes jobs **one at a time, sequentially** — it's
not multi-threaded. If one slow job type could block a fast, latency-sensitive
job type behind it, you'd want them on separate workers. That's why
`start-dev.ps1` starts two:

```
php artisan queue:work --queue=iqc,cc,default                      # IQC, colour-correction, this new artifact job
php artisan queue:work identification_database --queue=identification
```

The second uses a *different connection* (`identification_database`, its
own table `identification_jobs` per `config/queue.php`) and watches a
`identification` queue by name — so plant-ID jobs can't get stuck behind a
backlog of IQC/CC/artifact jobs, and vice versa. `--queue=iqc,cc,default`
on one worker means that single process drains all three of those named
queues, in the order jobs became available, highest-priority queue name
listed first if there's ever a tie.

### What this means for `PersistSegmentedArtifactsJob`

`->onQueue('default')` puts it on the same queue as the `default` worker
already watches (`--queue=iqc,cc,default`) — no new worker process needed,
it just starts showing up in that worker's existing feed. If that worker
isn't running, dispatched jobs accumulate in the `jobs` table silently
(visible via `php artisan queue:monitor` or a plain `SELECT * FROM jobs`) —
nothing will error, but nothing will progress either, which would look like
a regression of the exact symptom this patch fixes. Keep `start-dev.ps1`'s
`[3/10] Queue worker (iqc + cc + default)` window running (or `composer run
dev`, which launches `queue:listen` instead — same effect, auto-reloads on
code changes but with slightly more overhead per job).
