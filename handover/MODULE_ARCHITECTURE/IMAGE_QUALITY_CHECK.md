# Image Quality Check (IQC)

This monorepo, `image_quality_check/` (Python, FastAPI, port 9001). Follows
[`MODULE_FORMAT.md`](MODULE_FORMAT.md); see [`README.md`](README.md) for how this
folder is organised. Companion to [`../DATAFLOW.md`](../DATAFLOW.md) §1 step 2 (the
IQC stage of the upload → IQC → CC → dual submission flow) and
[`DIGITISATION_PIPELINE.md`](DIGITISATION_PIPELINE.md).

## Overview

A single-file, model-free image gatekeeper. Input: a batch of uploaded specimen sheet
images (multipart). Output: one accept/reject decision per image, with reasons and
numeric metrics (resolution, blur score, exposure mean/std), posted back to Laravel as
a callback. No ML model, no GPU, no vendored framework — just Pillow for decode/EXIF
and OpenCV for a Laplacian blur score, which is why it's the one digitisation-adjacent
service that runs by default in `docker-compose.yml` (no `profiles:` gate, unlike
`id`/`dig`/`herbascan`). The entire service is `image_quality_check/app/main.py`
(334 lines) — there is no second file worth reading separately.

## How it's built

- **Single FastAPI app** (`app/main.py`), two routes (`/health`, `/api/v1/jobs/upload`),
  no auth on either — unlike HerbaScan's `/measure`/`/resegment`, nothing here checks
  an API key. `config('services.image_quality_check.api_key')` exists on the Laravel
  side (`config/services.php:67`) but `IQC_API_KEY` is **never read** by `main.py` —
  it's a dead config entry, not a wired-up check (see "Known gaps/gotchas").
- **Fire-and-forget upload, synchronous-feeling response** — `upload_job` (`main.py:83-121`)
  buffers every file into memory (`_read_limited`, chunked, aborts mid-read past
  `IQC_MAX_FILE_BYTES`), returns `202`-shaped JSON immediately, and hands the actual
  evaluation to a `BackgroundTasks.add_task(process_and_callback, ...)` — so the HTTP
  response never waits on image decoding.
- **Bounded CPU work via one shared thread pool** — `_POOL`
  (`concurrent.futures.ThreadPoolExecutor(max_workers=IQC_MAX_WORKERS)`, `main.py:60`)
  is a **module-level singleton**, not one pool per job. `process_and_callback`
  (`main.py:139-175`) submits every image in a job to this one pool via
  `loop.run_in_executor` and `asyncio.gather`s the results — so concurrent jobs share
  the same worker cap instead of each spinning up their own threads and multiplying
  memory use. This is the comment at `main.py:44` ("One pool shared by every job so
  concurrent jobs cannot multiply decode memory").
- **No model, no weights** — `evaluate_image` (`main.py:178-276`) is pure
  Pillow + OpenCV: EXIF-aware decode, a resize-then-Laplacian blur score, and
  mean/std exposure stats. Nothing to load at startup, nothing to download, nothing
  that can OOM-kill the process the way HerbaScan's multi-model load can — this is
  the structural reason IQC needs no child-process isolation (contrast with
  [`HERBASCAN.md`](HERBASCAN.md)'s "Execution model").
- **Retrying callback, not fire-and-forget** — `post_callback` (`main.py:279-334`)
  retries up to `IQC_CALLBACK_MAX_RETRIES` times with a fixed delay
  (`IQC_CALLBACK_RETRY_DELAY_SECONDS`) on timeout/request error, and logs (never
  raises) on final failure — so a slow/flaky Laravel response doesn't crash the
  background task, but there's no dead-letter queue either; a permanently-failed
  callback just leaves the job stuck at whatever status Laravel last saw.

## Pipeline flow (per image, `evaluate_image`)

Not a multi-stage pipeline like HerbaScan — one function evaluates one image
end-to-end, run once per image across the shared thread pool. In order, with early
returns:

1. **Decode** — `Image.open(io.BytesIO(image.content))`. On any decode failure
   (including Pillow's own `DecompressionBombError` on a pathological header —
   verified by `tests/test_upload_limits.py::test_pillow_hard_bomb_limit_is_still_a_clean_reject`,
   a PNG whose header claims a 20000×20000 canvas), returns immediately with
   `decision: "reject"`, `reasons: [{"code": "decode_failed"}]`, and empty metrics —
   never a 500, always a clean per-image reject (`main.py:183-195`).
2. **EXIF orientation read + normalize** — reads EXIF tag `274` (orientation) before
   transposing, then calls `ImageOps.exif_transpose` to get a normalized image
   (`main.py:197-203`). The raw EXIF value and a mapped `normalized_rotation`
   (`ROTATION_BY_EXIF = {1: 0, 3: 180, 6: 270, 8: 90}`, `main.py:30`) both go into the
   response — this is **display-rotation metadata for Laravel's frontend preview**,
   not a value forwarded to any other microservice (see "Data ingested").
3. **Hard resolution check** — if `width < IQC_HARD_MIN_WIDTH or height < IQC_HARD_MIN_HEIGHT`
   (default `1000×700`): immediate reject, `resolution_hard_fail`, short-circuits
   before any pixel analysis (`main.py:209-219`).
4. **Soft resolution check** — if below `IQC_SOFT_MIN_WIDTH`/`HEIGHT` (default
   `1800×1200`) but above the hard floor: **does not reject** — appends a
   `resolution_soft_warning` reason and continues to blur/exposure checks
   (`main.py:220-224`). This is the only check in the function that can add a reason
   without changing `decision` away from `"accept"`.
5. **Downscale for analysis** — converts to RGB and resizes so the longest side is
   ≤1200px (`main.py:228-235`) before the OpenCV steps — the blur/exposure metrics are
   computed on this downscaled copy, not the full-resolution original, so
   `laplacian_variance` is **not comparable across images of very different native
   resolutions in an absolute sense** (same downscale target normalizes most of that,
   but the resize is a fixed max-dimension, not a fixed scale factor).
6. **Blur score** — grayscale + `cv2.Laplacian(...).var()` against `IQC_LAPLACIAN_THRESHOLD`
   (default `120`); below it, rejects with `blur_detected` (`main.py:237-246`).
7. **Exposure mean check** — grayscale mean outside `[IQC_EXPOSURE_MIN_MEAN, IQC_EXPOSURE_MAX_MEAN]`
   (default `30`-`220`) rejects with `exposure_fail` (`main.py:248-258`).
8. **Exposure contrast check** — grayscale std below `IQC_EXPOSURE_MIN_STD` (default
   `20`) rejects with `low_contrast` (`main.py:260-265`). Steps 6-8 are independent —
   **all three run regardless of whether an earlier one already rejected**, so a
   rejected image's `reasons` list can carry multiple codes at once (unlike the
   resolution checks, which short-circuit).

Final decision is `"reject"` if *any* of steps 6-8 failed (or step 1/3 short-circuited
earlier); otherwise `"accept"`, possibly carrying a `resolution_soft_warning` reason
despite being accepted.

## Data ingested

- **`POST /api/v1/jobs/upload`** (multipart, from `ImageQualityCheckService::submitStoredImages()`
  in Laravel, `ImageQualityCheckService.php:22-60`) — `job_id`, `image_manifest`
  (JSON array of `{stored_path, original_filename}`, index-aligned with the uploaded
  files — `main.py:99-100` maps `manifest[index]` to each `images[index]`, so a
  mismatched order between the two would silently mislabel results), and one or more
  `images` files. No `config_overrides`, no auth header — contrast with HerbaScan's
  same-shaped endpoint. `IQC_MAX_FILES` (default 500) caps the batch; each file is
  read in `READ_CHUNK_BYTES` (1 MiB) pieces and aborted mid-read past
  `IQC_MAX_FILE_BYTES` (default 50 MiB) — verified by
  `tests/test_upload_limits.py::test_oversize_check_aborts_while_reading`.
- **Produced (read back by Laravel)** — a single callback per job (not per image, not
  progressive) with a `summary` (`accepted`/`rejected`/`total` counts) and an `images`
  array, one entry per input image: `stored_path`, `filename`, `status` (always
  `"completed"` per image — IQC has no per-image "running" state), `decision`
  (`"accept"`|`"reject"`), `reasons` (list of `{code, message}`), `metrics`
  (`width`, `height`, `laplacian_variance`, `exposure_mean`, `exposure_std` — present
  only as far as evaluation got before any early return), `exif_orientation`,
  `normalized_rotation`. Consumed by `ImageQualityCheckCallbackController::status()`
  → `ImageQualityCheckStateService::applyCallback()` (see "Routes offered"), which:
  - Writes every per-image field onto `ExtractJobImage` (`iqc_status`, `iqc_decision`,
    `iqc_reasons`, `iqc_metrics`, `iqc_payload`, `exif_orientation`,
    `normalized_rotation`, and `accepted_for_submission = (decision === 'accept')`) —
    `ImageQualityCheckStateService.php:160-203`.
  - **Immediately and automatically dispatches Colour Correction** for the job once
    IQC completes (`ImageQualityCheckStateService.php:154`, `$this->ingestion->dispatchColourCorrection($job)`)
    — this happens regardless of how many images were rejected, as long as at least
    one was accepted. The job itself moves to `status: 'accepted'`, waiting for a
    **human** to trigger the actual OCR+HerbaScan dual submission
    (`DigitisationController::submitAcceptedBatch`) — IQC/CC are automatic, OCR/HerbaScan
    submission is not.
  - If **every** image was rejected, the job still reaches `status: 'accepted'` (not
    `'failed'`) with an explanatory `error_message` listing the rejected filenames,
    waiting for the reviewer to override decisions and submit manually
    (`ImageQualityCheckStateService.php:118-132`) — a 100% rejection rate is a
    "nothing to do yet" state, not an error state.
  - `normalized_rotation`/`exif_orientation` end up on `ExtractJobImage`, primarily as a
    **frontend preview-rotation hint** (`DigitisationController.php:151-152,329,694`,
    `digitisation.tsx:957`) behind a `manual_rotation` override
    (`ExtractJobImage.php:119`, `effectiveRotation()`: `$this->manual_rotation ?? $this->normalized_rotation ?? 0`).
    This effective value **is** sent onward, but only on one of the two submission
    legs, and silently dropped by its receiver: `DigitisationController.php:525` adds
    `'rotation' => $image->effectiveRotation()` to each manifest entry for the **OCR**
    leg, and `OcrPipelineService.php:57-59` includes it when present — but
    `digitisation_pipeline/app/app.py` never reads a `rotation` key from the manifest
    anywhere, so it's sent and silently ignored. The **HerbaScan** leg never gets it at
    all: `HerbascanService::submitStoredImages()` sends no manifest field for rotation,
    and HerbaScan's own `/api/v1/jobs/upload` doesn't accept one (`jobs.py` only takes
    `job_id`/`run_name`/`files`/`config_overrides`) — consistent with
    [`HERBASCAN.md`](HERBASCAN.md)'s note that HerbaScan's detection must assume the
    same orientation CC's input did, since nothing tells it otherwise.
- **If IQC is disabled by the admin toggle** (`PipelineSetting::iqcEnabled()`), this
  whole service is never called: `DigitisationIngestionService::startPipeline()`
  branches straight to `autoAcceptWithoutIqc()` (`DigitisationIngestionService.php:113-136`),
  which marks every image `accept`/`accepted_for_submission = true` with a fixed
  `{"note": "IQC disabled by admin"}` reason, reaches the exact same
  `quality_check_pass_waiting_submission` state the real callback's success path
  reaches, and calls the same `dispatchColourCorrection()` — a deliberately identical
  landing state so nothing downstream needs to know whether IQC ran at all.

## Routes offered

### IQC API (FastAPI, port 9001)

| Method | Route | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | none | Liveness check (used by the Docker `HEALTHCHECK`) |
| POST | `/api/v1/jobs/upload` | **none** | Accepts a batch, evaluates in a background task, calls back once with the whole job's results |

### Outbound callback to Laravel

The real integration contract — what `ImageQualityCheckCallbackController::status()`
(`herbarium_digitisation/app/Http/Controllers/Api/ImageQualityCheckCallbackController.php:19-34`)
validates and `ImageQualityCheckStateService::applyCallback()` consumes. Sent once per
job (not streamed per-image), with up to `IQC_CALLBACK_MAX_RETRIES` retries
(`main.py:290-328`) and a fixed `Authorization: Bearer {IQC_CALLBACK_TOKEN}` header —
checked by `VerifyIqcCallbackToken` middleware
(`app/Http/Middleware/VerifyIqcCallbackToken.php`), which **fails closed on both an
unset expected token and a missing/mismatched provided one** (`hash_equals`,
constant-time), same pattern as HerbaScan's `require_api_key`.

```
POST {IQC_CALLBACK_URL}/{job_id}/status
{
  "status": "completed",
  "summary": {"accepted": 0, "rejected": 0, "total": 0},
  "images": [
    {
      "stored_path": "...", "filename": "...", "status": "completed",
      "decision": "accept|reject",
      "reasons": [{"code": "...", "message": "..."}],
      "metrics": {"width": 0, "height": 0, "laplacian_variance": 0.0,
                  "exposure_mean": 0.0, "exposure_std": 0.0},
      "exif_orientation": null, "normalized_rotation": 0
    }
  ]
}
```

Unlike HerbaScan, there is **no separate progress callback** — Laravel only hears from
IQC once, at the end (`main.py:139-175` builds the whole payload before the single
`post_callback` call). A job sits at `iqc_status: 'queued'`/`'running'` (set by Laravel
itself when dispatching, `ImageQualityCheckStateService.php:48-56` only handles a
`running` *status string* if IQC ever sends one — in practice it never does, since
`main.py` has no code path that posts an intermediate status).

## Config / env

`image_quality_check/.env` (all optional — every var has a default, nothing crashes
the service at startup, unlike HerbaScan's required upload/output dirs):

| Var | Default | Notes |
| --- | --- | --- |
| `IQC_CALLBACK_URL` | `""` (disables callback — just logs a warning) | overridden to `http://app:8000/api/internal/iqc/jobs` in this stack's `docker-compose.yml` |
| `IQC_CALLBACK_TOKEN` | `""` | must equal Laravel's `IQC_CALLBACK_TOKEN` (`config('services.image_quality_check.callback_token')`) |
| `IQC_CALLBACK_TIMEOUT_SECONDS` | `30` | |
| `IQC_CALLBACK_MAX_RETRIES` | `3` | |
| `IQC_CALLBACK_RETRY_DELAY_SECONDS` | `1.5` | fixed delay, not exponential backoff |
| `IQC_SOFT_MIN_WIDTH`/`HEIGHT` | `1800`/`1200` | below this: warn, still accept |
| `IQC_HARD_MIN_WIDTH`/`HEIGHT` | `1000`/`700` | below this: reject, skip all further checks |
| `IQC_MAX_FILE_BYTES` | `52428800` (50 MiB) | enforced mid-read, not just on the final size |
| `IQC_LAPLACIAN_THRESHOLD` | `120` | lower = more tolerant of blur |
| `IQC_EXPOSURE_MIN_MEAN`/`MAX_MEAN` | `30`/`220` | grayscale mean range |
| `IQC_EXPOSURE_MIN_STD` | `20` | contrast floor |
| `IQC_MAX_FILES` | `500` | per upload request |
| `IQC_MAX_WORKERS` | `4` | size of the one shared thread pool (`main.py:60`) |

**Resources**: CPU-only by design — no GPU reservation in `docker-compose.yml`'s `iqc`
service (contrast with HerbaScan's `deploy.resources.reservations.devices: nvidia`).
No model weights, so no startup load time and nothing to auto-download. This is also
the one digitisation-leg service with no `profiles:` gate — it starts on a plain
`docker compose up -d`.

## Key files

| File | Responsibility |
| --- | --- |
| `image_quality_check/app/main.py` | The entire service — FastAPI routes, per-image evaluation, callback delivery (see "Pipeline flow") |
| `image_quality_check/tests/test_upload_limits.py` | Upload-limit edge cases: oversize file, too many files, mid-read abort, decompression-bomb PNG, worker-pool sizing |
| `image_quality_check/Dockerfile` | `python:3.11-slim`, non-root user, no write access needed (in-memory processing only), `HEALTHCHECK` against `/health` |
| `herbarium_digitisation/app/Services/ImageQualityCheckService.php` | HTTP client — builds the manifest, posts the multipart batch |
| `herbarium_digitisation/app/Jobs/DispatchImageQualityCheckJob.php` | Queued (`iqc` queue), marks the job `iqc_status: dispatching/running`, calls the service |
| `herbarium_digitisation/app/Http/Controllers/Api/ImageQualityCheckCallbackController.php` | Validates and routes the callback payload |
| `herbarium_digitisation/app/Services/ImageQualityCheckStateService.php` | The real logic: per-image field writes, accepted/rejected bookkeeping, auto-dispatches CC, decides the job's next `progress_step` |
| `herbarium_digitisation/app/Http/Middleware/VerifyIqcCallbackToken.php` | Fails-closed bearer check on the inbound callback |
| `herbarium_digitisation/app/Services/DigitisationIngestionService.php` | `startPipeline()`/`autoAcceptWithoutIqc()` — the admin on/off toggle's bypass path, landing in the same state IQC's own success path would |
| `herbarium_digitisation/app/Models/ExtractJobImage.php` | Stores `iqc_*` fields, `normalized_rotation`, and the `manual_rotation ?? normalized_rotation ?? 0` display-rotation accessor |

## Limitations / caveats

What the gatekeeping approach itself cannot guarantee, independent of whether the
code is working exactly as intended:

- **Every threshold is a fixed heuristic cutoff, not a learned or validated one.**
  Hard/soft resolution floors, the Laplacian blur threshold, and the exposure
  mean/std bounds are all config constants tuned by inspection — this repo carries
  no precision/recall figures, confusion matrix, or labeled accept/reject dataset
  showing what these specific cutoffs trade off.
- **The blur metric is a generic sharpness heuristic, not a legibility check.**
  `cv2.Laplacian(...).var()` measures overall image sharpness, not whether a label's
  handwriting or print is actually readable. A technically "sharp enough" photo can
  still have illegible text (small, faint, or low-contrast handwriting the Laplacian
  variance doesn't penalize), and a slightly soft photo of an otherwise highly
  legible label can be rejected.
- **Metrics are computed on a downscaled copy, which thresholds tuned against
  full-resolution images wouldn't account for.** All three OpenCV metrics
  (blur, exposure mean, exposure contrast) run on a copy resized to a 1200px max
  dimension (`main.py:228-235`) — any future threshold retuning done against
  full-resolution reference images would need to replicate this downscale first.
- **No feedback loop exists from downstream OCR/HerbaScan success back into these
  thresholds.** An image that passes IQC but still fails OCR or segmentation (or
  vice versa — a flagged image that would have worked fine) never informs
  recalibration anywhere in this codebase; the thresholds are a one-time human
  judgment call, not validated against actual downstream outcomes.

## Known gaps / gotchas

- **`IQC_API_KEY` is configured on the Laravel side but never checked by the service.**
  `config('services.image_quality_check.api_key')` exists (`config/services.php:67`)
  but `image_quality_check/app/main.py` never reads any API-key env var and
  `/api/v1/jobs/upload` has no auth dependency at all — unlike HerbaScan, where the
  equivalent endpoints fail closed without one. If this was meant to gate the upload
  endpoint, it was never wired up on the Python side.
- **The OCR leg's `rotation` manifest field is sent but never read.** Laravel computes
  `effectiveRotation()` (manual override, else IQC's `normalized_rotation`, else `0`)
  and attaches it to each manifest entry sent to `digitisation_pipeline`
  (`DigitisationController.php:525`, `OcrPipelineService.php:57-59`), but
  `digitisation_pipeline/app/app.py` has no code path that reads a `rotation` key from
  the manifest at all — it's computed, transmitted, and silently dropped. The mirror
  image of the `IQC_API_KEY` gap below: there it's configured but unchecked on the
  receiver; here it's sent but unused on the receiver.
- **No progress callback, only a final one.** Unlike HerbaScan's `post_progress`/
  `post_final` split, IQC posts exactly once per job, after every image in the batch
  has been evaluated. A large batch gives Laravel no visibility into partial progress
  until the whole thing finishes.
- **A permanently-failed callback has no recovery path.** `post_callback` retries and
  logs on final failure, but there's no dead-letter queue, re-delivery mechanism, or
  Laravel-side timeout — a job can get stuck at `iqc_status: 'running'` indefinitely if
  every retry fails (e.g. a token mismatch after a rotation on one side only).
- **Blur/exposure metrics are computed on a downscaled copy**, not the original
  resolution (`main.py:228-235`, max dimension 1200px) — worth knowing before tuning
  `IQC_LAPLACIAN_THRESHOLD` against full-resolution test images.
- **The soft-resolution warning never changes the decision.** `resolution_soft_warning`
  can appear on an otherwise-accepted image; it's purely informational and easy to miss
  if a reader assumes any entry in `reasons` implies a rejection.
