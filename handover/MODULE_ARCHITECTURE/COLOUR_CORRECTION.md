# Colour Correction (CC)

This monorepo, `colour_correction/` (Python, FastAPI, port 9002). Follows
[`MODULE_FORMAT.md`](MODULE_FORMAT.md); see [`README.md`](README.md) for how this
folder is organised. Companion to [`../DATAFLOW.md`](../DATAFLOW.md) §1 step 3,
[`DIGITISATION_PIPELINE.md`](DIGITISATION_PIPELINE.md), and
[`IMAGE_QUALITY_CHECK.md`](IMAGE_QUALITY_CHECK.md) (CC is dispatched automatically from
IQC's success path, not from a separate trigger).

## Overview

A reference-colour-card-based image corrector. Input: an IQC-accepted specimen sheet
image. Output: a colour-corrected copy (where a 24-patch ColorChecker card was found
in frame) archived to SeaweedFS, plus diagnostics (detected card bbox, resolved
orientation, ΔE2000 before/after). **Pure enrichment, not a gate**: unlike IQC, CC
never blocks or advances the job's main `status`/`progress_step`, and its output is
never read by OCR or HerbaScan — both of those always submit the *original* upload
(see [`DIGITISATION_PIPELINE.md`](DIGITISATION_PIPELINE.md) "Data ingested"). The
corrected copy is for the herbarium record/display only.

One FastAPI service (`app/main.py`, 377 lines) wrapping one CV/colour-science library
module (`app/colour_correct.py`, 362 lines) and a YOLOv5 colour-card detector loaded
via `torch.hub` at startup. No vendored framework to skip reading — both files are
short enough to read in full, and both are this module's own code.

## How it's built

- **Entry point** — single FastAPI app (`app/main.py`), 3 routes
  (`/health`, `/api/v1/jobs/upload`, `/api/v1/corrected/{path}`), **no auth on any of
  them** — same as IQC, unlike HerbaScan's `/measure`/`/resegment`.
- **Structural near-clone of IQC's `main.py`** — same manifest parsing
  (index-aligned `image_manifest` ↔ `images`), the same module-level shared
  `ThreadPoolExecutor` + `BackgroundTasks` pattern, the same retrying `post_callback()`.
  See [`IMAGE_QUALITY_CHECK.md`](IMAGE_QUALITY_CHECK.md) "How it's built" for that
  shared pattern in detail — this doc only covers what's different.
- **Detector loaded once at process startup, not per job** —
  `@app.on_event("startup")` → `load_detector_on_startup()` (`main.py:60-74`) →
  `colour_correct.load_detector(WEIGHTS_PATH)` →
  `torch.hub.load("ultralytics/yolov5", "custom", path=..., trust_repo=True)`
  (`colour_correct.py:100-109`). If it fails, `_detector` stays `None` and
  `_detector_load_error` is set — `/health` reports `"degraded"` rather than crashing
  (`main.py:77-79`), and `/api/v1/jobs/upload` returns `503` rather than silently
  accepting jobs it can't process (`main.py:134-138`).
- **File-based output, not in-memory** — unlike IQC, a corrected image is written to
  local disk (`CC_OUTPUT_DIR`) and only its *relative path* travels in the callback
  (`corrected_path`); Laravel pulls the actual bytes afterward through a dedicated
  download route (see "Routes offered"). This is the structural reason CC needs a
  `GET` route IQC has no equivalent of.
- **Self-pruning, off by default** — `_prune_output()` runs once per batch, before any
  image is evaluated (`main.py:115-124,193`), deleting anything under `CC_OUTPUT_DIR`
  older than `CC_OUTPUT_TTL_HOURS`. Default is `0`, which disables it entirely — see
  "Known gaps/gotchas" for what this means in practice (it's not theoretical; the
  evidence is already on disk).

## Pipeline flow (`colour_correct.py::correct_image`, per image)

Not a staged job-level pipeline like HerbaScan's — one function processes one image
end-to-end, called once per image across the shared thread pool. In order:

1. **Detect the card** — `detect_card_bbox()` runs the YOLOv5 detector and keeps the
   highest-confidence `colorcard`-class box; raises `RuntimeError` (→ `decision: "skipped"`,
   not `"failed"`) if none clears `CC_DETECT_CONF_THRESHOLD` (default `0.6`) — no card
   in frame is an expected, non-fatal outcome (`colour_correct.py:112-125`, `main.py:259-263`).
2. **Rectify and sample the 24 patches** — `sample_card()` (`colour_correct.py:264-280`)
   tries, in order: (a) `rectify_card()` — fit a *rotated* minimum-area rectangle to the
   card's dark frame via Otsu threshold + contours, then perspective-warp it upright,
   so a tilted card doesn't shift the sampling grid by a whole patch; then (b)
   `find_patch_extents()` on the warped image — locate the patch area from the
   coloured blobs themselves (filtered by area/aspect-ratio/not-touching-border), since
   trusting the frame outline alone can be thrown off by a neighbouring shadow; (c) if
   either step fails, falls back to axis-aligned `refine_card_bbox()` + a fixed border
   inset (`CC_BORDER_INSET_FRAC_X`/`Y`). `sample_patches()` then means each cell with a
   centered inset (`CC_SAMPLE_INSET_FRAC`, default `0.35` of each cell) to avoid patch
   borders/glare.
3. **Resolve orientation** — `resolve_orientation()` (`colour_correct.py:283-309`)
   tests all 8 dihedral transforms (4 rotations × mirrored/not) of the sampled grid,
   fits a crude per-channel gain to the unknown capture illuminant for each, and keeps
   the lowest-MSE match against the active profile's reference values. This is what
   makes the pipeline independent of how the card was physically placed in frame —
   there's no fixed "card must be oriented this way" assumption.
4. **Fit the colour-correction matrix** — `matrix_colour_correction_Cheung2004()`
   (from the `colour-science` library) fits a polynomial CCM mapping sampled → reference
   sRGB, with `terms=CC_CCM_TERMS` (**default `4`, deliberately not `7` or `10`** — see
   "Known gaps/gotchas" for why raising this is a trap).
5. **Apply to the whole image** — the same CCM is applied to every pixel of the full
   image, not just the card region (`colour_correct.py:348-352`).
6. **Validate via ΔE2000** — `delta_e_batch()` computes CIEDE2000 between the sampled
   patches and the profile's reference values, before and after correction
   (`delta_e_before_mean`/`delta_e_after_mean`/`delta_e_after_max`) — returned as
   diagnostics so a caller can judge correction quality, but **nothing in this service
   acts on these numbers** (no threshold rejects a bad correction — see gotchas).

`main.py::evaluate_image` wraps this: decode + EXIF-transpose → `correct_image()` →
`_write_corrected_image()` (path-traversal-guarded against a malicious `stored_path`,
`main.py:300-319`) → classify as `corrected`/`skipped`/`failed`.

## Data ingested

- **`POST /api/v1/jobs/upload`** (multipart, from `ColourCorrectionService::submitStoredImages()`
  in Laravel, `ColourCorrectionService.php:22-61`) — `job_id`, `image_manifest`
  (JSON array of `{stored_path, original_filename}`, index-aligned with `images`,
  same pattern/risk as IQC's), one or more `images` files. No auth, no
  `config_overrides`. Dispatched only for images where
  `ExtractJobImage::effectivelyAccepted()` is true (user override, else
  `accepted_for_submission` — `DispatchColourCorrectionJob.php:38-42`,
  `ExtractJobImage.php:122-127`) — i.e. the same "included in this job" flag
  HerbaScan's submission uses, deliberately not an IQC-specific check, so CC keeps
  working unchanged if IQC is ever removed.
- **`GET /api/v1/corrected/{corrected_path}`** — Laravel's pull-back route
  (`ColourCorrectionService::downloadCorrectedImage()`), path-traversal guarded
  (`main.py:82-97`, resolves and checks `relative_to(OUTPUT_DIR)`).
- **Produced (read back by Laravel)** — a single end-of-job callback (`summary` +
  per-image `decision`/`corrected_path`/`reasons`/`metrics`), consumed by
  `ColourCorrectionCallbackController::status()` →
  `ColourCorrectionStateService::applyCallback()`. For each `"corrected"` result, the
  state service immediately pulls the file via `downloadCorrectedImage()` and
  re-uploads it to SeaweedFS under `digitisation/corrected/{external_job_id}/{basename}`
  (`ColourCorrectionStateService.php:157-168`). **If that archive step throws, the
  reported decision is rewritten from `"corrected"` to `"failed"`** before being saved
  (`ColourCorrectionStateService.php:113-127`) — "without an archived copy there is
  nothing downstream can use" (the code's own comment). So the `cc_decision` Laravel
  ends up storing is not simply a mirror of what the Python service decided; it can be
  downgraded on Laravel's side after the fact.
- **`corrected_path` means two different things on the two sides** — the Python
  service's callback reports a path *relative to its own local disk*
  (`CC_OUTPUT_DIR`); after archiving, Laravel overwrites `ExtractJobImage.corrected_path`
  with the **SeaweedFS storage key** instead (`ColourCorrectionStateService.php:141`,
  comment: "SeaweedFS key, not the CC microservice's local path"). Only the
  Laravel-side final value is usable by anything else in the app.
- CC never touches `ExtractJob.status`/`progress_step` at all
  (`ColourCorrectionStateService.php:33-34`'s own docstring) — a CC failure, or a job
  where CC was never dispatched (IQC disabled *and* CC removed), cannot block
  digitisation or submission.

## Routes offered

### CC API (FastAPI, port 9002)

| Method | Route | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | none | Liveness; reports `"degraded"` if the detector failed to load |
| POST | `/api/v1/jobs/upload` | none | Accepts a batch, corrects in a background task, calls back once; `503` if the detector never loaded |
| GET | `/api/v1/corrected/{corrected_path:path}` | none | Streams one corrected file back for Laravel to archive; path-traversal guarded |

### Outbound callback to Laravel

```
POST {CC_CALLBACK_URL}/{job_id}/status
{
  "status": "completed",
  "summary": {"corrected": 0, "skipped": 0, "failed": 0, "total": 0},
  "images": [
    {
      "stored_path": "...", "filename": "...", "status": "completed",
      "decision": "corrected|skipped|failed",
      "corrected_path": "...", "reasons": [{"code": "...", "message": "..."}],
      "metrics": {"card_bbox": [0,0,0,0], "orientation": "rot0", "orientation_mse": 0.0,
                  "delta_e_before_mean": 0.0, "delta_e_after_mean": 0.0, "delta_e_after_max": 0.0}
    }
  ]
}
```

Same shape/validation pattern as IQC's callback (`ColourCorrectionCallbackController::status()`
validates `decision` against `in:corrected,skipped,failed`), same retry logic
(`CC_CALLBACK_MAX_RETRIES`, fixed delay), same bearer-token auth via
`VerifyColourCorrectionCallbackToken` (fails closed on both an unset expected token and
a missing/mismatched provided one — identical to `VerifyIqcCallbackToken`). Unlike IQC,
there is no separate progress callback here either — one callback per job, at the end.

## Config / env

`colour_correction/.env` (all optional, nothing required to crash at startup — the
*detector* can fail to load without the process crashing, see "How it's built"):

| Var | Default | Notes |
| --- | --- | --- |
| `CC_CALLBACK_URL` | `""` (disables callback) | overridden to `http://app:8000/api/internal/colour-correction/jobs` in this stack's `docker-compose.yml` |
| `CC_CALLBACK_TOKEN` | `""` | must equal Laravel's `CC_CALLBACK_TOKEN` (`config('services.colour_correction.callback_token')`) |
| `CC_CALLBACK_TIMEOUT_SECONDS` / `MAX_RETRIES` / `RETRY_DELAY_SECONDS` | `30` / `3` / `1.5` | same pattern as IQC |
| `CC_OUTPUT_DIR` | `./corrected_output` | local disk; volume-mounted in `docker-compose.yml` so it survives container recreation |
| `CC_WEIGHTS_PATH` | `weights/herbarium_region.pt` | gitignored, volume-mounted read-only |
| `CC_MAX_FILE_BYTES` / `MAX_FILES` | 50 MiB / `500` | same enforcement as IQC |
| `CC_MAX_WORKERS` | `2` | shared thread pool size — half IQC's default |
| `CC_OUTPUT_TTL_HOURS` | `0` (disabled) | age-based deletion of `CC_OUTPUT_DIR` contents, run once per batch before processing |
| `CC_DETECT_CONF_THRESHOLD` | `0.6` | YOLOv5 confidence floor for the `colorcard` class |
| `CC_DETECTION_PAD_FRAC` | `0.15` | padding around the rough detection box before refinement |
| `CC_BORDER_INSET_FRAC_X`/`Y` | `0.06` / `0.04` | fallback-path inset when rectification fails |
| `CC_SAMPLE_INSET_FRAC` | `0.35` | per-patch centering inset when sampling |
| `CC_CCM_TERMS` | `4` | Cheung 2004 term count — see "Known gaps/gotchas" |

**Resources**: CPU-only (no GPU reservation in `docker-compose.yml`'s `cc` service,
unlike HerbaScan/`ai-identification`), but **needs network access on first container
start**: `torch.hub.load("ultralytics/yolov5", ...)` clones the `ultralytics/yolov5`
GitHub repo into `~/.cache/torch/hub` the first time it runs, and the cloned repo's own
`requirements.txt` is checked/reinstalled at load time (this is *why* `requirements.txt`
pins plain `opencv-python`, not `-headless` — the hub loader would silently undo
`-headless` anyway, per the Dockerfile's own comment). `docker-compose.yml` mounts a
`cc-torch-cache` volume specifically so this clone survives container recreation rather
than re-cloning (and needing GitHub access) every restart.

## Key files

| File | Responsibility |
| --- | --- |
| `colour_correction/app/main.py` | FastAPI routes, per-image orchestration, callback delivery, output pruning (see "Pipeline flow"/"How it's built") |
| `colour_correction/app/colour_correct.py` | The actual CV/colour-science algorithm — detection, rectification, orientation resolution, CCM fit/apply, ΔE validation |
| `colour_correction/tests/test_upload_limits.py` | Upload limits, path-escape rejection on write, TTL pruning, worker-pool sizing |
| `colour_correction/weights/herbarium_region.pt` | The YOLOv5 colour-card detector checkpoint (no provenance note — see gotchas) |
| `colour_correction/INTEGRATION_PLAN.md` | Build log / design doc — accurate as of its last update; §6 lists genuinely open items (used below) |
| `herbarium_digitisation/app/Services/ColourCorrectionService.php` | HTTP client — submit batch, pull a corrected file back |
| `herbarium_digitisation/app/Jobs/DispatchColourCorrectionJob.php` | Queued (`cc` queue); selects images via `effectivelyAccepted()`, not an IQC-specific flag |
| `herbarium_digitisation/app/Http/Controllers/Api/ColourCorrectionCallbackController.php` | Validates and routes the callback payload |
| `herbarium_digitisation/app/Services/ColourCorrectionStateService.php` | The real logic: per-image field writes, SeaweedFS archiving, decision downgrade on archive failure |
| `herbarium_digitisation/app/Http/Middleware/VerifyColourCorrectionCallbackToken.php` | Fails-closed bearer check on the inbound callback |
| `herbarium_digitisation/app/Services/ImageQualityCheckStateService.php` | `applyCallback()`'s success path is what actually triggers CC's dispatch (`dispatchColourCorrection()`) — see [`IMAGE_QUALITY_CHECK.md`](IMAGE_QUALITY_CHECK.md) |

## Limitations / caveats

What the correction technique itself cannot guarantee, independent of whether the
code is working exactly as intended:

- **Only correctable with a known, ground-truthed reference card in frame.** The
  entire pipeline is anchored on `profile.reference_srgb` — the X-Rite ColorChecker
  Classic 24's published sRGB values, pulled from the `colour-science` library's
  built-in dataset (`colour_correct.py:67-78`). A sheet photographed without any
  ColorChecker in frame gets `decision: "skipped"`, not a degraded correction — there
  is no fallback colour model. A sheet photographed with a **different** physical
  card (a QPcard, a printed swatch, a faded/damaged card) either won't be detected at
  all (the YOLOv5 model only recognises one generic `colorcard` class, trained on
  whatever cards its training set contained) or, worse, **will** be detected and
  "corrected" against the wrong reference values with no way for the pipeline to know
  — `CARD_PROFILES["qpcard"] = None` (`colour_correct.py:94`) means that failure mode
  is still open, not yet caught.
- **The correction is only as good as the card's own ground truth, which is a
  published spec, not a per-unit measurement.** `reference_srgb` assumes every
  physical ColorChecker Classic 24 card matches the manufacturer's documented values
  under the documented illuminant (`colour_correct.py:68-71`'s own comment: "citeable
  and versioned", not "measured on this card"). Card aging, fading, manufacturing
  variance, and the actual capture illuminant (vs. the reference's documented one)
  are all unmodeled — the pipeline has no way to detect or compensate for a card that
  has itself drifted from its printed spec.
- **The ΔE2000 diagnostics are informative, not corrective.** `delta_e_after_mean`/`_max`
  tell you how well *this specific* fit matched the reference on the 24 sampled
  patches — they say nothing about colours the card doesn't sample (skin-tone-like
  specimen pigments, a dark leaf, a pale label background), since the correction
  matrix is fit only on 24 points and then applied to the whole image. A low
  in-sample ΔE does not imply a low error everywhere in the image.
- **The 4-term CCM was chosen for generalization over fit quality, as a measured
  trade-off, not a free parameter.** The module's own comment
  (`colour_correct.py:49-53`) is explicit that 7/10-term fits score better *on the
  card's own patches* but produce ΔE 10-21 (a large, visible error) on colours the
  card doesn't cover, per an uncommitted `compare_terms.py` script run on a small
  Kew-plus-phone-photo set. That validation set's size and representativeness aren't
  documented here, so "4 generalizes better" is itself a conclusion from a small,
  unreproducible-from-this-repo experiment, not a guarantee for every future photo.
- **Orientation resolution assumes the card is undamaged and fully visible.** Step 3
  (`resolve_orientation()`) picks the best-fitting one of 8 dihedral transforms by
  minimum error — if the card is partially occluded, creased, or has patches sampled
  incorrectly upstream, the "best fit" is still just the least-bad of 8 wrong
  options, and nothing flags that the chosen orientation's MSE was itself high.

## Known gaps / gotchas

- **`CC_API_KEY` is configured on the Laravel side but never checked by the service**
  — same pattern as IQC's `IQC_API_KEY` (see [`IMAGE_QUALITY_CHECK.md`](IMAGE_QUALITY_CHECK.md)).
  `config('services.colour_correction.api_key')` exists (`config/services.php:86`) but
  neither `ColourCorrectionService.php` sends it nor does `main.py` check for it on any
  route.
- **Local output has no cleanup by default, and this isn't theoretical.**
  `CC_OUTPUT_TTL_HOURS` defaults to `0` (disabled), and Laravel's archive step only
  *reads* the corrected file via `GET /api/v1/corrected/...` — nothing deletes it from
  `colour_correction/corrected_output/` afterward. The evidence is already on disk in
  this repo: dozens of `corrected_output/run_*` directories dated from September through
  late October 2026, none pruned. On a long-running deployment without `CC_OUTPUT_TTL_HOURS`
  set, this grows unbounded.
- **A successful correction can still end up reported as `"failed"`.** If the
  post-correction SeaweedFS archive upload throws, `ColourCorrectionStateService`
  rewrites the decision before saving it — the per-image outcome in the database isn't
  a direct mirror of what the Python service actually decided.
- **`corrected_path` is two different kinds of value depending on which side's code
  you're reading** — a local-disk-relative path from the Python service's own callback,
  overwritten by a SeaweedFS storage key once Laravel archives it. Don't assume the
  column always means "path on the CC service's disk."
- **No UI exposes the corrected image yet** (per `INTEGRATION_PLAN.md` §6) —
  `corrected_path` is stored and functionally archived, but there's no preview/download
  route reading from the `s3` disk the way `imagePreview()` reads local `stored_path`.
- **`CC_CCM_TERMS=4` is deliberately not the best-scoring option.** The module's own
  comment (`colour_correct.py:49-53`) says `terms=7` or `10` score better *on the card's
  own patches* but fail badly (ΔE 10-21) on colours the card doesn't cover, per a
  `compare_terms.py` script not included in the packaged app. Raising this without
  re-running that comparison would look like an improvement on in-sample metrics while
  silently regressing real-world correction quality.
- **ΔE2000 diagnostics are computed but never acted on.** `delta_e_after_mean`/`_max`
  are returned in `metrics` for every corrected image, but nothing in this service (or,
  as far as this doc traces, on the Laravel side) rejects or flags a correction with a
  poor fit — a card that was mis-detected or badly lit can still produce a `"corrected"`
  decision with a high post-correction ΔE and no visible warning.
- **`qpcard` card profile is a stub** (`CARD_PROFILES["qpcard"] = None`) — only the
  X-Rite ColorChecker Classic 24 is active; a sheet photographed with a different
  physical reference card has no profile to match against.
- **`weights/herbarium_region.pt` has no provenance/version record** (flagged in the
  module's own `INTEGRATION_PLAN.md` §6) — unlike `digitisation_pipeline`'s GLM-OCR
  weights or HerbaScan's, there's no citation for what this checkpoint was trained on
  or when, so there's no way to tell if a replacement file is the right one without
  re-running validation.
