# Colour Correction — Modular Service Integration Plan

Status: **implemented (2026-08-28), including frontend indicators.** CC now runs
automatically after IQC accepts a job's images, dispatched via one seam
(`DigitisationIngestionService::dispatchColourCorrection()`, called from
`ImageQualityCheckStateService`) so that if IQC is ever removed, only that one call site
needs to move — the CC service/job/controller/state-service classes have zero IQC
dependency. §4 below is now a record of what was built, not a to-do list; see §6 for what's
still open (`qpcard` profile, weights provenance, live end-to-end smoke test).

---

## 1. The pattern to mirror: Image Quality Check (IQC)

IQC is the reference implementation for "a Python microservice bolted onto the Laravel
pipeline." Every piece below has a 1:1 analog we need to create for CC.

**Registry**: [README_MASTER.md](../README_MASTER.md) lists every microservice, its stack,
and port. IQC = `image_quality_check/`, FastAPI, port **9001**.

### 1.1 Python microservice side (`image_quality_check/app/main.py`)
- Single FastAPI app, `POST /api/v1/jobs/upload` accepts `job_id` (form field), an optional
  `image_manifest` (JSON string mapping upload index → `{stored_path, original_filename}`),
  and `images` (multipart files).
- Returns `202`-style `{job_id, status: "accepted", queued_images}` immediately; actual
  processing happens in a `BackgroundTasks` task (`process_and_callback`), not before
  responding.
- Processes images in a `ThreadPoolExecutor` (CPU-bound OpenCV work), builds a summary,
  then POSTs the result back to Laravel via `post_callback()` — a small retry loop
  (`IQC_CALLBACK_MAX_RETRIES`, exponential-ish delay) hitting
  `{IQC_CALLBACK_URL}/{job_id}/status` with `Authorization: Bearer {IQC_CALLBACK_TOKEN}`.
- `GET /health` for liveness.
- All tunables come from env vars loaded via `python-dotenv` (`load_dotenv()` at import
  time), e.g. `IQC_SOFT_MIN_WIDTH`, `IQC_LAPLACIAN_THRESHOLD`, etc.

### 1.2 Laravel side — one file per concern
| Concern | File | Role |
|---|---|---|
| Config | `herbarium_digitisation/config/services.php` → `'image_quality_check'` block | `url`, `api_key`, `callback_token`, `uploads_dir` — all from `env()` |
| HTTP client (submit) | `app/Services/ImageQualityCheckService.php` | Builds a multipart request, attaches each stored image by absolute path, POSTs to `{url}/api/v1/jobs/upload`. Throws `RuntimeException` on non-2xx. |
| Async dispatch | `app/Jobs/DispatchImageQualityCheckJob.php` (`ShouldQueue`, `tries=3`, `backoff=30`, queue name `iqc`) | Loads the `ExtractJob` + its images, calls the service, updates job state to `running`/`dispatching`/`failed`. Has a `failed()` handler for terminal queue failures. |
| Callback ingress route | `routes/api.php` → `Route::middleware(VerifyIqcCallbackToken::class)->prefix('internal/iqc/jobs')->group(...)` → `POST {jobId}/status` | The URL the Python service's `IQC_CALLBACK_URL` points at. |
| Callback auth | `app/Http/Middleware/VerifyIqcCallbackToken.php` | Constant-time bearer-token check against `config('services.image_quality_check.callback_token')`. Returns 500 if the token isn't configured (misconfigured ≠ silently open), 401 if the presented token doesn't match. |
| Callback controller | `app/Http/Controllers/Api/ImageQualityCheckCallbackController.php` | Validates the payload shape, looks up `ExtractJob` by `external_job_id`, delegates to the state service, catches exceptions and marks the job failed rather than 500ing back to Python. |
| State machine | `app/Services/ImageQualityCheckStateService.php` | The real logic: normalizes `status` (`pending/queued/running` → `running`, etc.), is idempotent against duplicate "completed" callbacks, applies per-image decisions, recomputes accepted/rejected counts, and decides the job's next `progress_step`. |
| DB schema | `database/migrations/2026_03_13_120000_add_iqc_columns_and_extract_job_images_table.php` | Adds `iqc_status`, `accepted_images_count`, `rejected_images_count`, `iqc_summary`, `iqc_started_at/completed_at/failed_at` to `extract_jobs`; creates `extract_job_images` with `iqc_status`, `iqc_decision`, `iqc_reasons` (json), `iqc_metrics` (json), `iqc_payload` (json), `iqc_checked_at`, `accepted_for_submission`, plus `exif_orientation`/`normalized_rotation`. |
| Pipeline hook | `app/Services/DigitisationIngestionService.php::ingestFilesIntoJob()` | After storing uploaded files as `ExtractJobImage` rows, dispatches `DispatchImageQualityCheckJob::dispatch($job->getKey())->onQueue('iqc')` and marks the job `iqc_status=queued`. |
| Secrets | `.env` — `IQC_SERVICE_URL`, `IQC_CALLBACK_TOKEN` (same value in both Laravel's and the Python service's `.env`) | See README_MASTER.md §8 for the token-generation one-liner. |
| Dev orchestration | `start-dev.ps1` step 8 | Starts `uvicorn app.main:app --host 0.0.0.0 --port 9001 --reload` from `image_quality_check/`, alongside `php artisan queue:work --queue=iqc,default` (step 3). |
| Tests | `tests/Unit/{Services,Jobs,Controllers,Middleware}/*ImageQualityCheck*` | Unit-level coverage per class above, no HTTP to the real Python service. |

Queue worker note: IQC jobs run on the `iqc` queue specifically —
`php artisan queue:work --queue=iqc,default` — not the default worker alone.

---

## 2. Current state of `colour_correction/`

Already built (uncommitted, `git status` shows these as new `A` files):

- `colour_correction/app/main.py` — **near-identical structural clone** of IQC's
  `main.py`: same manifest parsing, same `ThreadPoolExecutor` + `BackgroundTasks` pattern,
  same retrying `post_callback()`. Differences:
  - Loads a YOLOv5 colour-card detector **once at startup** (`@app.on_event("startup")`),
    not per-request; `/health` reports `"degraded"` if the detector failed to load.
  - Decision vocabulary is `corrected` / `skipped` / `failed` (not `accept`/`reject`).
    `skipped` = no colour card detected in frame (`RuntimeError` from
    `colour_correct.correct_image`) — this is an expected, non-fatal outcome, not an error.
  - On success, writes a corrected image file under `CC_OUTPUT_DIR` and returns
    `corrected_path` (relative) in the per-image result, alongside `metrics` (renamed from
    IQC's usage — here it's the diagnostics dict below).
- `colour_correction/app/colour_correct.py` — the actual CV pipeline: detect a 24-patch
  ColorChecker via the YOLOv5 model → refine bbox via contour detection → sample the 24
  patches → resolve one of 8 dihedral orientations by best fit → fit a Cheung 2004
  polynomial colour-correction matrix → apply to the whole image → validate via ΔE2000.
  `correct_image()` returns `(corrected_uint8, diagnostics)` where diagnostics =
  `{card_bbox, orientation, orientation_mse, delta_e_before_mean, delta_e_after_mean,
  delta_e_after_max}`.
  - `CARD_PROFILES` supports multiple physical card models; only
    `colorchecker_classic` (X-Rite ColorChecker Classic 24, reference values pulled live
    from the `colour-science` package) is filled in. `qpcard` is a stubbed `None` —
    filling it in needs the manufacturer's reference sRGB values, not guessed ones.
  - Card type is **not** auto-detected from the photo (YOLO only has one generic
    `colorcard` class) — `ACTIVE_PROFILE` is hardcoded to `colorchecker_classic` for now.
- `colour_correction/requirements.txt` — FastAPI/uvicorn/opencv stack matching IQC, plus
  `torch`/`torchvision`/`colour-science`/`pandas` for the CV pipeline, plus the transitive
  deps `torch.hub.load('ultralytics/yolov5', ...)` needs at runtime (ultralytics, gitpython,
  matplotlib, etc. — these aren't imported directly but the cached hub module needs them).
- `colour_correction/.env.example` — already anticipates the Laravel callback route:
  `CC_CALLBACK_URL=http://127.0.0.1:8000/api/internal/colour-correction/jobs`. Also has all
  the CV pipeline's tunables (`CC_DETECT_CONF_THRESHOLD`, `CC_BORDER_INSET_FRAC_X/Y`, etc.)
  and `CC_WEIGHTS_PATH=weights/herbarium_region.pt` (weights file already present).
- `.python-version` present (matches IQC's per-service venv convention).

**Not yet done — everything on the Laravel side**, and README_MASTER.md /
`start-dev.ps1` don't mention `colour_correction/` at all yet.

---

## 3. Design decision (resolved): where CC sits in the pipeline

**Decided: Option B, non-blocking.** CC dispatches automatically the moment IQC marks a
job's images accepted (inside `ImageQualityCheckStateService::applyCallback()`'s completed
branch, guarded by `$acceptedCount > 0`), and only processes the `effectivelyAccepted()`
images. CC failures never fail the wider job — `cc_status` records `failed` independently
of `status`/`success`, so Herbascan/OCR submission (`DigitisationController::submitAcceptedBatch`)
is completely unaffected by CC's outcome. `corrected_path` is recorded per image but nothing
downstream reads it yet (see §6).

The original open question below is kept for context on why Option B was chosen.

Current flow (`DigitisationIngestionService::ingestFilesIntoJob`): upload → store images →
dispatch IQC → (IQC callback) → accepted images wait for user submission → (presumably)
Herbascan/OCR downstream.

Colour correction needs a firm answer to **"correct before or after IQC?"** before wiring
the dispatch hook:

- **Option A — CC before IQC** (colour-correct every upload first, run IQC's blur/exposure/
  resolution checks against the *corrected* image). Correction could shift exposure/contrast
  stats IQC checks against, so IQC's thresholds might need re-tuning against corrected
  output.
- **Option B — CC after IQC, on accepted images only** (don't waste GPU/CPU time
  colour-correcting images that are about to be rejected for blur/resolution anyway).
  Matches the "quality gate first, expensive processing second" shape the rest of the
  pipeline already uses (IQC gates before Herbascan/OCR too).
- **Option C — CC as a fully independent, parallel side-channel** (runs alongside IQC,
  writes a `corrected_path` that later stages *may* prefer over the original, but doesn't
  block/gate anything). Lowest coupling, but then nothing actually consumes the corrected
  image unless every downstream consumer is taught to check for it.

Leaning towards **Option B** (mirrors the existing "gate, then enrich" shape, avoids
wasted work on rejected images) — but this is a product/pipeline decision, not something to
infer silently. Confirm with the user before implementing the dispatch hook.

Also unresolved: does `corrected_path` **replace** `stored_path` for downstream consumers
(Herbascan, OCR, thumbnails, the specimen detail viewer), or does it live alongside as an
optional enhanced version? That determines whether `ExtractJobImage` needs a new
`corrected_path` column consumed everywhere `stored_path` currently is, or just a
CC-specific column nothing else touches yet.

---

## 4. Implementation (mirrors §1.2 — done)

1. **Config**: `config/services.php` → add a `colour_correction` block (`url`,
   `callback_token`, mirroring `image_quality_check`'s shape). `.env.example` → add
   `CC_SERVICE_URL`, `CC_CALLBACK_TOKEN`.
2. **DB migration**: new migration adding to `extract_jobs`: `cc_status`,
   `cc_summary` (json), `cc_started_at/completed_at/failed_at`, and possibly
   `corrected_images_count`/`skipped_images_count`/`failed_images_count` (CC's three
   decision states vs IQC's two). To `extract_job_images`: `cc_status`, `cc_decision`
   (`corrected|skipped|failed`), `cc_reasons` (json), `cc_metrics` (json, i.e. the
   diagnostics dict), `cc_payload` (json), `cc_checked_at`, `corrected_path`.
3. **`app/Services/ColourCorrectionService.php`**: clone of `ImageQualityCheckService`,
   POSTs to `{url}/api/v1/jobs/upload` the same multipart shape.
4. **`app/Jobs/DispatchColourCorrectionJob.php`**: clone of `DispatchImageQualityCheckJob`,
   own queue name (e.g. `cc`) — remember to add it to
   `php artisan queue:work --queue=iqc,cc,default` (and `start-dev.ps1` step 3).
5. **`app/Http/Middleware/VerifyColourCorrectionCallbackToken.php`**: clone of
   `VerifyIqcCallbackToken`, checks `config('services.colour_correction.callback_token')`.
6. **`app/Http/Controllers/Api/ColourCorrectionCallbackController.php`**: clone of
   `ImageQualityCheckCallbackController`; validation rules need `decision` to accept
   `corrected|skipped|failed` (not `accept|reject`), and `corrected_path` as an optional
   string field.
7. **`app/Services/ColourCorrectionStateService.php`**: clone of
   `ImageQualityCheckStateService`'s shape (idempotency guard, running/failed/completed
   branches, per-image apply loop) but with CC's 3-way decision vocabulary instead of IQC's
   2-way accept/reject, and no "all rejected → waiting override" branch (that's IQC-specific
   semantics — CC's `skipped` isn't a rejection, just "nothing to correct").
8. **Route**: `routes/api.php` → mirror the IQC block:
   ```php
   Route::middleware(VerifyColourCorrectionCallbackToken::class)
       ->prefix('internal/colour-correction/jobs')
       ->group(function () {
           Route::post('{jobId}/status', [ColourCorrectionCallbackController::class, 'status'])
               ->name('colour-correction.callback.status');
       });
   ```
   (Matches `CC_CALLBACK_URL` already set in `colour_correction/.env.example`.)
9. **Pipeline hook**: once §3 is resolved, add the dispatch call in
   `DigitisationIngestionService` (Option B: dispatch from wherever IQC's "accepted, waiting
   for submission" transition currently happens, i.e. likely inside
   `ImageQualityCheckStateService::applyCallback`'s completed branch, not at ingestion time).
10. **README_MASTER.md**: add `colour_correction/` to the microservice table (pick a port —
    9001 is IQC, 9002 seems free), add a `§7.x Colour Correction (CC)` setup section mirroring
    §7.2, add its callback token to §8's token-generation list.
11. **`start-dev.ps1`**: add a start step for `colour_correction/`, extend the queue-worker
    command to include the CC queue.
12. **Tests**: mirror `tests/Unit/{Services,Jobs,Controllers,Middleware}/*ImageQualityCheck*`
    for each new CC class.

---

## 5. What was built (file inventory)

- Migration: `database/migrations/2026_08_28_000000_add_cc_columns_and_extract_job_images.php`
  — `cc_status`, `corrected_images_count`, `skipped_images_count`, `failed_images_count`,
  `cc_summary`, `cc_started_at/completed_at/failed_at` on `extract_jobs`; `cc_status`,
  `cc_decision`, `cc_reasons`, `cc_metrics`, `cc_payload`, `cc_checked_at`, `corrected_path`
  on `extract_job_images`.
- `app/Services/ColourCorrectionService.php` — HTTP client, clone of `ImageQualityCheckService`.
- `app/Jobs/DispatchColourCorrectionJob.php` — queue `cc`, selects images via
  `ExtractJobImage::effectivelyAccepted()`, marks `cc_status=skipped` if none are accepted.
- `app/Http/Middleware/VerifyColourCorrectionCallbackToken.php` — clone of `VerifyIqcCallbackToken`.
- `app/Http/Controllers/Api/ColourCorrectionCallbackController.php` — validates
  `decision: corrected|skipped|failed` + optional `corrected_path`.
- `app/Services/ColourCorrectionStateService.php` — 3-way decision handling, non-blocking
  failure (never touches `status`/`success`), idempotent against duplicate completions.
- `routes/api.php` — `POST /api/internal/colour-correction/jobs/{jobId}/status`, matches
  `colour_correction/.env.example`'s `CC_CALLBACK_URL` unchanged.
- `config/services.php` — `colour_correction` block (`url`, `api_key`, `callback_token`).
- `app/Models/ExtractJob.php` / `ExtractJobImage.php` — new `cc_*`/`corrected_path` fillable + casts.
- `app/Services/DigitisationIngestionService.php::dispatchColourCorrection()` — the one
  decoupling seam; called from `ImageQualityCheckStateService`'s accepted-images branch.
- `app/Providers/AppServiceProvider.php` — registered `ColourCorrectionService`/`ColourCorrectionStateService` singletons.
- `.env.example` (herbarium_digitisation) — `CC_SERVICE_URL`, `CC_CALLBACK_TOKEN`.
- `start-dev.ps1` — starts CC on port 9002, queue worker now `--queue=iqc,cc,default`.
- `README_MASTER.md` — CC added to the microservice table (§ intro), new §7.2b, §8 token list.
- Tests: `ColourCorrectionServiceTest`, `ColourCorrectionStateServiceTest`,
  `DispatchColourCorrectionJobTest`, `ColourCorrectionCallbackControllerTest`, plus a
  `VerifyColourCorrectionCallbackToken` describe block added to the existing
  `VerifyCallbackTokenTest.php`. Full Pest suite: 253 passed / 7 failed, all 7 pre-existing
  and unrelated (`PasswordResetTest`, `TwoFactorChallengeTest`, `DigitisationOutputsTest` —
  none touch IQC/CC/ExtractJob cc_ fields).

## 5b. Frontend indicators (added after §5)

Both endpoints the frontend already polls now carry CC data:
- `DigitisationController::jobsSummary()` — added `cc_status`, `corrected_images_count`,
  `skipped_images_count`, `failed_images_count` per job.
- `DigitisationController::status()` — added the same job-level fields, plus per-image
  `cc_status`, `cc_decision`, `cc_reasons`, `corrected_path`.

Rendered in:
- `resources/js/pages/user/job-review.tsx` (the dedicated `/digitisation/review` page) —
  each image card now shows a "Colour correction: ✓ corrected / skipped / failed / n/a"
  line plus any `cc_reasons`, right under the existing IQC line.
- `resources/js/pages/user/job.tsx` — job history cards show a "Colour corrected: N ·
  Skipped: N · Failed: N" line next to "Accepted/Rejected" (only when there are accepted
  images), and the pre-submit review modal's per-image grid shows a small "🎨 Colour
  corrected / no card detected / failed" tag next to IQC reasons.
- `resources/js/pages/user/digitisation.tsx` (the live upload page) was deliberately left
  untouched — CC only starts once IQC fully completes, by which point that page's complex
  slot-based upload state machine has already resolved; `job-review.tsx`/`job.tsx` are where
  a user actually reviews per-image outcomes.

## 5c. SeaweedFS archiving + data-path wiring (added after §5b)

`corrected_path` used to be the CC microservice's own local-disk relative path (only that
process could read it). Now it's a live SeaweedFS storage key, and it's actually consumed
downstream:

**CC service (`colour_correction/app/main.py`)** — new `GET /api/v1/corrected/{corrected_path:path}`
endpoint, serving files under `CC_OUTPUT_DIR` via `FileResponse`, with a `Path.relative_to()`
containment check against path traversal. Mirrors HerbaScan's existing pull-based result-file
download pattern (`HerbascanService::downloadResultFile`) rather than pushing bytes through
the JSON callback.

**Laravel — archive on callback**:
- `ColourCorrectionService::downloadCorrectedImage()` — GETs the file from the CC service.
- `ColourCorrectionStateService::archiveCorrectedImage()` — called from `applyImageDecisions()`
  whenever `decision === 'corrected'`; downloads the bytes and `Storage::disk('s3')->put()`s
  them to `digitisation/corrected/{external_job_id}/{basename(corrected_path)}` (SeaweedFS,
  same disk/bucket everything else in the app already uses). The stored `corrected_path`
  column now holds *this* S3 key, not the CC-local one.
- **If archiving fails** (CC service unreachable, S3 write error), the image's `cc_decision`
  is downgraded from `corrected` to `failed` with a `storage_archive_failed` reason appended
  — deliberate: without an archived copy, nothing downstream can use it, so it must not be
  reported as usable. This only touches that one image's row, never the job's overall status.
- Idempotency: the existing "duplicate completed callback" guard in `applyCallback()` means
  this archive step can't double-run on a retried callback.

**Laravel — data path (actual consumption)**:
- `DigitisationController::submitAcceptedBatch()` now includes `corrected_storage_path` in
  each accepted image's payload when `cc_decision === 'corrected'` (i.e. the SeaweedFS key
  from above).
- `HerbascanService::submitStoredImages()` and `OcrPipelineService::submitStoredImages()` both
  check for `corrected_storage_path` first — if set and it exists on the `s3` disk, they
  attach those bytes (`Storage::disk('s3')->get()`) instead of reading the original file off
  local disk. Falls through to the original `fopen()`-on-local-path behaviour unchanged when
  no corrected copy exists (rejected image, CC still running, CC skipped/failed, or archiving
  failed) — fully backward compatible, verified by the pre-existing tests for both services
  still passing untouched.
- OCR's manifest (`stored_path` per image, used to match results back on callback) still
  reports the **original** `stored_path` even when corrected bytes are attached — identity
  doesn't change, only which bytes get processed.
- Herbascan/OCR were chosen as the integration point (not, say, swapping the DB's `stored_path`
  itself) specifically so the original upload is never overwritten or lost — it stays
  available for audit/re-processing/preview, and only the actual downstream processing step
  gets the corrected pixels.

Net effect: an image that IQC accepts and CC successfully corrects now has its corrected
version (not the original) sent to HerbaScan and OCR. Everything else (rejected images, CC
still running, CC skipped because no colour card was found, CC failed, archive-to-S3 failed)
falls through to the original, unmodified upload — never silently drops an image from the batch.

Verified: `php -l` on every touched PHP file, `npm run types:check` (zero errors), and Pest
— `ColourCorrectionStateServiceTest` gained archiving-success and archiving-failure cases
(`Storage::fake('s3')` + a mocked `ColourCorrectionService`), `HerbascanServiceTest` and
`OcrPipelineServiceTest` each gained a case proving the corrected copy is attached instead of
the original when present. Full suite: still 253 passed / 7 pre-existing unrelated failures
(same three files as before — none touch this code).

## 6. Still open

- `qpcard` profile is still a stub in `colour_correct.py` — out of scope until the
  manufacturer reference sheet is available; `colorchecker_classic` is the only active profile.
- No `weights/herbarium_region.pt` provenance/version note exists — worth confirming this is
  the right checkpoint before going live (mirrors AI-ID's pattern of needing model files
  handed over by a teammate, per README_MASTER.md §7.1).
- No UI surfacing of the SeaweedFS-archived corrected image itself yet (no preview/download
  link) — `corrected_path` is stored and now functionally used in the data path, but a user
  can't visually inspect the corrected version anywhere; would need a preview route mirroring
  `imagePreview()` but reading from the `s3` disk instead of local `stored_path`.
- Run `php artisan migrate` against a real dev DB and start both the IQC and CC uvicorn
  processes (plus SeaweedFS) to exercise the full callback → archive → submission loop
  end-to-end — everything above was verified with Pest's SQLite in-memory suite and
  `Storage::fake('s3')`/`Http::fake()`, not a live round trip through the actual services.
