# HerbaScan (Segmentation & Measurement)

Sibling repo at `../HerBioScan-Segmentation` (relative to this repo's root, i.e.
`HerBioScan_website`; GitHub: `HerBioScan/HerBioScan-Segmentation`) — *not* part of this monorepo, not in this repo's git history. Follows the
[`DIGITISATION_PIPELINE.md`](DIGITISATION_PIPELINE.md) template; see [`README.md`](README.md)
for how this folder is organised. Companion to [`../DATAFLOW.md`](../DATAFLOW.md) §1
step 4 (the HerbaScan leg of the dual OCR+HerbaScan submission).

## Overview

A license-clean rewrite of the LeafMachine2 pipeline. Input: a directory of herbarium
sheet scans (full-res, often ~8000×11000px). Output: per-component measurements (area,
perimeter, length/width axes, aspect ratio) in both px and cm, phenology flags,
annotated overlay images, and censored/redacted copies — all keyed by `job_id` and
streamed back to Laravel. One orchestrator class, `LeafMachinePipeline`
(`herbascan/pipeline/pipeline.py`), backs two entry points: a CLI (`herbascan.py`) for
one-shot batch runs, and a FastAPI service (port 9000 in this stack's Docker Compose,
default 5000 standalone) that Laravel drives over HTTP + async callbacks.

`detectron2/` at the repo root is a full vendored copy of Meta's Detectron2 framework
(Apache-2.0) — not HerbaScan's own code. It's imported in exactly one place (optional
Stage 4, leaf segmentation) and is otherwise safe to ignore when reading this repo.

## How it's built

- **Entry points** — `herbascan.py` (CLI) and `herbascan/api/main.py` (FastAPI app,
  mounts 4 routers: `health`, `jobs`, `measure`, `resegment`).
- **Orchestrator** — `herbascan/pipeline/pipeline.py::LeafMachinePipeline.run()`, the
  single place all 10 stages execute, per batch (`project.batch_size` images decoded
  into RAM at once — see "Config" below). The module's own top-of-file docstring
  (lines 10-19) is **stale** — it lists only 9 stages and omits phenology/censoring;
  the real stage count/order is only visible in `run()`'s log lines
  (`"Stage X/10: ..."`, see "Pipeline flow" below).
- **Detection** — `herbascan/detection/{detectors.py, onnx_detector.py}` — three
  independent ONNX YOLOv5-style detectors: ACD (`detection.archival_model`, ruler/label/
  barcode/etc, 9 classes), PCD (`detection.plant_model`, leaf/flower/fruit/etc, 11
  classes), and an optional landmark detector (`detection.landmark_model`,
  `run_landmarks: false` by default — its unique fields have zero ground truth to
  validate against; area/perimeter/length/width ship from segmentation regardless).
- **Segmentation** — `herbascan/segmentation/{plantsam_runner.py, samhq_segmenter.py,
  leaf_segmenter.py, mask_postprocess.py}` — SAM-HQ ViT-L (`plantsam` config section)
  always runs, box-prompted from Stage 1's PCD boxes, for **every** plant component
  class (leaf, flower, fruit, etc.), not just leaves. Detectron2 Mask R-CNN
  (`segmentation` config section) is a second, optional pass, but *only* over the PCD
  leaf boxes; it falls back automatically to the SAM-HQ mask (tagged
  `"source": "sam_hq_fallback"`) either for the whole run (Detectron2 not importable)
  or per-box (Detectron2 returned nothing for that box). Each path measures its own
  masks with a **different geometry implementation** — see "Pipeline flow" Stages 3-4.
- **Measurement geometry — two independent implementations, not one**:
  `herbascan/segmentation/mask_postprocess.py::_build_annotation_from_mask` (plain
  OpenCV: `contourArea`/`arcLength`/`minAreaRect`/`convexHull`/`moments` on the mask's
  contour) measures every SAM-HQ mask from Stage 3. `herbascan/processing/segment_geometry.py::measure_polygon`
  (Shapely — "exact, sub-pixel accurate" per its own docstring, OpenCV only as a
  fallback if Shapely isn't installed) measures Detectron2's own masks in Stage 4, and
  is also what the live `/measure` endpoint uses. The two compute near-identical fields
  (`area`, `perimeter`, `bbox_min`, `aspect_ratio`, `convexity`, `circularity`...) but
  are not the same code — a leaf's numbers can differ slightly depending on whether
  Detectron2 succeeded for that box or SAM-HQ's fallback geometry was used instead.
- **Processing** — `herbascan/processing/{ruler.py, ruler_matcher.py, landmarks.py,
  binarizer.py, overlay.py, phenology.py, censoring.py, segment_match.py}` — ruler
  px→cm conversion (38-class TorchScript classifier; a CLIP+LightGlue reference matcher
  is tried first, ~1.9% mean error vs ~54% for the fallback chain, and falls through
  per-ruler when its top-k matches disagree; a sklearn `poly_regressor.joblib` is the
  last-resort megapixel-based fallback when no ruler is detected at all; also reuses
  the DocEnTR binarizer weight to clean up the ruler's tick marks before reading the
  scale — a separate use of the same model from Stage 6's label-crop binarization),
  landmark/morphometric analysis (pure NumPy/OpenCV over 9 keypoint classes — apex/base
  angle, petiole length, midvein length, lobe count/position — *not* area or perimeter;
  those come from segmentation and are borrowed in via `segment_match.py::pick_best_segmentation`,
  see "Pipeline flow" Stage 5), label binarization (DocEnTR, clean-room reimplementation,
  not vendored — binarizes the *label* crop for legibility, not OCR), overlay drawing
  (pure visualisation, reads already-final state, see Stage 7), phenology heuristic,
  censoring/redaction.
- **Resilience pattern** — every stage method in `pipeline.py` wraps its
  processing-module import in `try/except ImportError` and logs+skips rather than
  raising. This isn't just Detectron2's documented fallback — the same pattern covers
  SAM-HQ, the ruler processor, and the landmark analyser. A missing optional dependency
  degrades one stage's output; it never aborts the run.
- **API** — `herbascan/api/{main.py, routers/*, schemas.py, auth.py, callbacks.py,
  runner.py, config.py}` — see "Routes offered" below.
- **Execution model** — `runner.py` always runs the actual pipeline in a **child
  process** (`multiprocessing`, spawn context), never in-thread, because loading ONNX +
  Detectron2 + SAM-HQ + DocEnTR simultaneously can get the process OOM-killed by the OS
  with **no Python exception** — which would otherwise take the whole FastAPI process
  (and every other in-flight job) down with it. A child-process kill only loses that one
  job; the parent observes the exit code and reports a proper `failed` callback instead.
- **Weights** — `herbascan/io/model_manager.py` auto-downloads from Hugging Face
  (`BlueSR/HerbaScan_Weights`) on first use, or via `herbascan --download-weights`;
  `weights/` itself is multi-GB and gitignored.

## Pipeline flow (10 stages, `LeafMachinePipeline.run()`)

Before stage numbering starts, `run()` does three one-time setup steps: initialise
output directories (`RunDirectories.build`, under `project.dir_output`/`project.run_name`),
discover input images (glob `project.dir_images` for `project.image_extensions`), and
load the three ONNX detectors (`ComponentDetector.load_models()` — the other models,
SAM-HQ/Detectron2/ruler classifier/DocEnTR, load lazily on first use of their stage and
are cached for the rest of the run via the pipeline's internal `_processor()` memoiser).
Then every batch (`project.batch_size` images — a 101MP scan is ~305MB decoded, so this
is the main RAM knob) runs the following 10 stages in order:

1. **Detecting components** — all three ONNX detectors run over the full-res image
   (`detection.archival_conf`/`plant_conf`/`landmark_conf` thresholds, `img_size: 1280`).
   PCD's boxes are kept as `record.detections_plant` and **never overwritten** by any
   later segmentation stage, because Stages 5 and 8 key off PCD's class ids, not
   segmentation output. A manual re-segmentation request substitutes reviewer-corrected
   boxes in place of this stage's own output for the overridden filenames
   (`plant_overrides` param), rather than skipping the stage.
2. **Processing rulers** — if `ruler.enabled` (default true): classifies the detected
   ruler crop (38-class TorchScript classifier) and derives a px→cm conversion factor.
   Runs **before segmentation** deliberately, so Stages 3-5 store geometry already
   converted to cm instead of converting a second time at export.
3. **Segmenting plant components (SAM-HQ)** — **always runs, not gated by any config
   flag.** Box-prompted from Stage 1's PCD boxes, for every detected plant-component
   class, not just leaves; post-detection filters (`plantsam.minimum_bbox_size_px`,
   `max_bbox_area_ratio`, `max_bbox_aspect_ratio`) discard degenerate boxes before
   inference. **This is also where measurement happens for this stage's masks**:
   `plantsam_runner.py` hands each mask to `mask_postprocess.py::_build_annotation_from_mask`,
   which extracts the mask's largest contour (`cv2.findContours`) and computes area,
   perimeter, oriented min-bbox (long/short axis via `cv2.minAreaRect`), convexity,
   concavity and circularity directly with OpenCV — a self-contained geometry pass, not
   a call into Stage 4's `measure_polygon`. For every **non-leaf** component (flower,
   fruit, etc.) this is the only measurement it will ever get, since Stage 4 only
   touches leaf boxes. Also the fallback mask (and fallback *geometry*, reused as-is) for
   Stage 4.
4. **Segmenting leaves (Detectron2)** — if `segmentation.run_leaf_segmentation`
   (default true): a second, independent pass, *only* over the PCD leaf boxes, using
   Detectron2 Mask R-CNN+PointRend. The only stage that imports the vendored
   `detectron2/` package. For whichever boxes it succeeds on, `leaf_segmenter.py` calls
   `segment_geometry.py::measure_polygon` (the Shapely-based implementation, also used
   by the live `/measure` endpoint) to measure its own mask — a **different** geometry
   implementation from Stage 3's. For any box Detectron2 fails on (or if the whole
   stage is unavailable), it reuses Stage 3's SAM-HQ mask **and its already-computed
   OpenCV geometry directly** (`derive_leaf_segmentations_from_plant_components`,
   `leaf_segmenter.py:41-55`) — it does not re-measure via `measure_polygon`. So a
   leaf's area/perimeter can come from either implementation depending on whether
   Detectron2 produced a mask for it; see "Known gaps/gotchas" below.
5. **Analysing landmarks** — always runs (gated only on *which* detections feed it, via
   `detection.run_landmarks` and `landmark_target_class_ids: [0, 1]`, i.e.
   leaf_whole/leaf_partial). This is really two jobs in one stage:
   - If `run_landmarks` is on: pure NumPy/OpenCV geometry over the 9 keypoint classes
     from Stage 1 — midvein trace, lamina tip/base, apex/base angle (reflex or not),
     lamina length/width, petiole length, lobe count/positions. These are fields a
     silhouette alone can't give you; `run_landmarks` defaults to `false` because this
     model's unique fields have zero ground truth to validate against (`configs/HerbaScan.yaml:62-68`).
   - **Regardless of that flag**, this is also where each leaf's *final* measurement
     record gets assembled: `landmarks.py:769-793` IoU-matches the leaf to its best
     mask from Stage 3/4 (`segment_match.py::pick_best_segmentation`) and copies that
     mask's `area`/`perimeter`/`long`/`short`/`aspect_ratio` into the leaf's record —
     preferring the cm-converted values when a ruler was found. If the keypoint model
     produced no `lamina_tip`/`lamina_base` (a real gap on real data, not a threshold
     issue), `lamina_length` is instead derived from the segmentation's oriented bbox
     long axis (`landmarks.py:803-810`). In other words: Stage 5 is where the exported
     row is finalized, not just where landmark-only extras get added.
6. **Binarizing labels** — if `binarizer.enabled` (**off by default**): DocEnTR
   binarizes the **label** crop specifically (the archival text/collector card ACD
   detected in Stage 1 — never the leaf) for legibility/export. **Not OCR** — no text
   is extracted, just contrast-cleaned for a human (or a downstream OCR step, which
   lives entirely in the separate `digitisation_pipeline` service, see
   [`DIGITISATION_PIPELINE.md`](DIGITISATION_PIPELINE.md)). The same DocEnTR weight
   (`weights/binarizer/small_256_8__epoch-10.pt`) is reused inside Stage 2 to clean up
   ruler tick marks before reading the scale — a separate use of the same model.
7. **Building overlays** — if `overlay.enabled` (default true): OpenCV drawing of
   detections/segmentations/landmarks/ruler crops over a copy of the original image,
   saved as JPEG (+ optional PDF). Runs *after* every measurement-producing stage
   (3-6), reads only already-final record state, and writes nothing back — it has zero
   influence on any number in the pipeline. Not a throwaway debug artifact though: the
   `Overlays/` images are real `result_files` shipped back to Laravel and served to
   reviewers as a visual-QA deliverable alongside the numeric results
   (`ComponentCropService.php:50`, `DigitisationOutputArtifactService.php:183` both
   treat `Overlays/` as a servable output type, same as segmentation crops and
   censored images).
8. **Detecting phenology** — if `phenology.enabled` (default true): counts Stage 1's
   reproductive-class detections against `phenology.minimum_reproductive_count` to flag
   `is_fertile`, and leaf detections (per `accept_only_ideal_leaves`) to flag
   `has_leaves`. Per-batch CSVs are merged into one run-level file after all batches finish.
9. **Censoring archival components** — if `censor.enabled` (default true): blurs or
   solid-fills (`censor.mode`) the configured archival classes (`censor.censor_classes`,
   default `label` + `barcode` — e.g. collector PII, institutional codes) and writes
   redacted copies to `Censored/`.
10. **Exporting data** — always runs: writes this batch's CSV/JSON
    (`export.save_csv`/`save_json`), crops (`export.save_crops`) and overlays
    (`export.save_overlay`) to disk. After every batch completes, a final merge step
    combines all batches' CSVs into the run-level `{run_name}_MEASUREMENTS.csv` that
    the API layer later parses into the completion callback's `results_data`.

Per-batch RAM is bounded by releasing each record's decoded image immediately after
Stage 10 for that batch, rather than holding the whole run's images in memory at once.

## Data ingested

- **`POST /api/v1/jobs/upload`** (multipart, from `HerbascanService::submitStoredImages()`
  in Laravel) — `job_id`, `run_name`, one or more `files`, optional `config_overrides`
  (JSON string; blocked keys: `dir_images_local`, `dir_output`, `run_name`, `dir_home` —
  Laravel can tune per-run thresholds/toggles but not redirect paths). Files are saved
  under `HERBASCAN_UPLOAD_DIR/<job_id>/`, stripped of any directory component in the
  filename. Always the **original** upload, never the colour-corrected copy — HerbaScan's
  detection boxes must be computed against the same orientation the stored-path/rotation
  metadata assumes (see `HerbascanService.php:68-72` and `../DATAFLOW.md` §1 step 4).
- **`POST /api/v1/jobs`** (JSON, pre-transferred-files mode) — same `job_id`/`run_name`/
  `config_overrides`, but expects files already present under
  `HERBASCAN_UPLOAD_DIR/<job_id>/` via some other transfer (SFTP/shared volume). Not
  used by the current Docker Compose setup — files travel over the multipart
  `/jobs/upload` path instead.
- **`POST /api/v1/measure`** — a single reviewer-edited polygon (pixel points) +
  optional `px_per_cm`, from the segmentation review UI's live outline editor.
  Stateless — nothing stored, recomputed via the same `measure_polygon` code the
  pipeline itself uses.
- **`POST /api/v1/digitisation/{job_id}/resegment`** — `request_id`, `boxes` (JSON
  `{filename: [{class_id, x1, y1, x2, y2}]}`), and the original image of every sheet
  named in `boxes` (`SegmentationResegmentService`/`HerbascanService::resegment()`).
  Saved to a dedicated `HERBASCAN_UPLOAD_DIR/<job_id>--resegment-<request_id>/`
  directory so a retried original job never picks these up as new input.
- **Produced (read back by Laravel)** — two parallel outputs, consumed by two different
  Laravel paths:
  - **`results_data`** on the final callback (`filename`, `component_name`, `area`,
    `perimeter`, `bbox_min_long_side`, `bbox_min_short_side`, `units`,
    `conversion_factor_applied`, `aspect_ratio`, `component_type`) — parsed by
    `runner.py`'s fixed `_MEAS_FIELDS` list out of the merged `{run_name}_MEASUREMENTS.csv`.
    **This is leaf-only**: `exporter.py::_write_csv` (`exporter.py:244`) iterates
    `record.measurements`, which `LandmarkProcessor` (Stage 5) populates only for leaf
    class ids (`landmark_target_class_ids: [0, 1]` — `component_type` here is
    `leaf_whole`/`leaf_partial`, never a flower/fruit label).
  - **Per-image `Data/Components/<filename>.json`** (`exporter.py::build_components_doc`,
    always written, not gated by `export.save_json`) — covers *every* segmented
    component on the sheet, leaf and non-leaf alike, straight from
    `record.segmentation_plant_components` (Stage 3's output). Laravel's
    `ComponentIngestService` (`IngestSegmentationComponentsJob`) filters `result_files`
    for `Data/Components/*.json` paths, downloads each via
    `HerbascanService::downloadResultFile()` (`GET /api/v1/jobs/{job_id}/results/{filename}`),
    and loads them into `extract_job_components` "so the review page can show every
    segmented component" — this, not `results_data`, is what actually backs the
    segmentation review UI.
  Both are produced per run; `result_files` itself lists every `.csv`/`.json`/`.png`/
  `.pdf`/`.jpg`/`.jpeg` under the job's output dir, including the two above.
  `PersistSegmentedArtifactsJob` → `SyncComponentCropsJob` continue the chain as crops
  land.

## Routes offered

### HerbaScan API (FastAPI, port 9000 in this stack; 5000 standalone)

| Method | Route | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | none | Liveness check |
| POST | `/api/v1/jobs/upload` | none | Multipart batch submit (recommended, cross-server) |
| POST | `/api/v1/jobs` | none | JSON submit for pre-transferred files |
| GET | `/api/v1/jobs/{job_id}/results/{filename}` | none | Streams one result file; path-traversal guarded |
| POST | `/api/v1/measure` | **Bearer `HERBASCAN_API_KEY`, fails closed** | Live polygon geometry for a reviewer-redrawn outline |
| POST | `/api/v1/digitisation/{job_id}/resegment` | **Bearer `HERBASCAN_API_KEY`, fails closed** | Re-segments only the reviewer-corrected boxes, one child process per request |

`require_api_key` (`herbascan/api/auth.py`) rejects both a mismatched token *and* an
unset `HERBASCAN_API_KEY` — an unset key can never mean "accept anything" (constant-time
comparison via `hmac.compare_digest`).

### Outbound callbacks to Laravel

The real integration contract — what `DigitisationJobCallbackController`/
`DigitisationResegmentCallbackController` on the Laravel side parse. All three carry
`Authorization: Bearer {LARAVEL_CALLBACK_TOKEN}` when that setting is non-empty, and are
fire-and-forget — a failed callback is logged, never raised, so a Laravel outage can't
abort a running job. **One 401 response permanently disables every further callback for
the HerbaScan process's lifetime** (not just that job) — a token rotation on the Laravel
side needs a HerbaScan restart.

- **Progress** — `POST {LARAVEL_CALLBACK_URL}/{job_id}/status`, once per stage:
  ```json
  {"job_id": "...", "status": "running", "progress_step": "Stage 3/10: Segmenting plant components (SAM-HQ)", "error_message": null}
  ```
- **Final** — same URL, once on completion/failure:
  ```json
  {"job_id": "...", "status": "completed|failed", "result_files": [...], "output_path": "...", "error_message": null,
   "results_data": [{"filename": "...", "component_name": "...", "area": 0.0, "perimeter": 0.0,
                      "bbox_min_long_side": 0.0, "bbox_min_short_side": 0.0, "units": "...",
                      "conversion_factor_applied": 0.0, "aspect_ratio": 0.0, "component_type": "..."}]}
  ```
- **Resegment final** — a deliberately separate route/payload (`/{job_id}/resegment`,
  `ResegmentCallback` not `FinalCallback`) so Laravel's resegment handler never
  re-triggers the full-job completion logic and wipes already-reviewed measurements:
  ```json
  {"job_id": "...", "request_id": "...", "status": "completed|failed", "result_files": [...], "error_message": null}
  ```

## Config / env

`herbascan/api/.env` (required vars crash the service at startup if missing):

| Var | Required | Default | Notes |
| --- | --- | --- | --- |
| `HERBASCAN_UPLOAD_DIR` | yes | — | |
| `HERBASCAN_OUTPUT_DIR` | yes | — | |
| `PORT` | no | 5000 | Docker image sets 9000, matching this stack's `herbascan-api` service |
| `LARAVEL_CALLBACK_URL` | no | `""` (disables callbacks) | must match `http://app:8000/api/internal/herbascan/jobs` |
| `LARAVEL_CALLBACK_TOKEN` | no | `""` | must equal Laravel's `HERBASCAN_CALLBACK_TOKEN` |
| `HERBASCAN_API_KEY` | no | `""` (fails closed) | must equal Laravel's `HERBASCAN_API_KEY` (`config('services.herbascan.api_key')`) — **not auto-wired** through this repo's root `.env`/`docker-compose.yml` the way `LARAVEL_CALLBACK_TOKEN` is; it only arrives via the optional `env_file: ../HerBioScan-Segmentation/herbascan/api/.env`, so it must be set by hand on both sides. Already flagged as a manual setup step in `handover/install_report.md:193` and `README_MASTER.md` §7.5. |
| `LM2_HOME` | no | repo root | |

Pipeline-level config (`configs/HerbaScan.yaml`, overridable per-job via
`config_overrides`): `project.batch_size` (RAM/throughput knob), per-stage
`device: cuda|auto|cpu|cuda:0`, and every stage's `enabled`/`run_*` toggle described in
"Pipeline flow" above.

**GPU**: the three ONNX detectors + SAM-HQ ViT-L + Detectron2 + the ruler CLIP/LightGlue
matcher all want CUDA concurrently. Confirmed OK on 8GB; 6GB cards OOM/corrupt the CUDA
context specifically running Detectron2 — the shipped default config already pins
`segmentation.device: cpu` to work around this, and `ruler.device` is also pinned to
`cpu` to keep the ruler matcher off GPU VRAM. On Windows, the GPU driver's 2-second TDR
timeout can kill the whole run silently mid-stage — no exception, no log line,
indistinguishable from an OOM.

## Key files

| File | Responsibility |
| --- | --- |
| `herbascan/pipeline/pipeline.py` | `LeafMachinePipeline` — the 10-stage orchestrator |
| `herbascan/detection/detectors.py`, `onnx_detector.py` | ACD/PCD/landmark ONNX detectors (Stage 1) |
| `herbascan/segmentation/plantsam_runner.py`, `samhq_segmenter.py` | SAM-HQ plant-component segmentation (Stage 3, always on, every component class) |
| `herbascan/segmentation/mask_postprocess.py` | `_build_annotation_from_mask` — OpenCV contour geometry (area/perimeter/min-bbox/convexity/circularity) for every Stage 3 mask; also what Stage 4's fallback reuses unmeasured |
| `herbascan/segmentation/leaf_segmenter.py` | Detectron2 leaf segmentation (Stage 4, optional, leaf boxes only) + SAM-HQ fallback wiring |
| `herbascan/processing/ruler.py`, `ruler_matcher.py` | px→cm conversion + reference-ruler matching (Stage 2); reuses the Stage 6 binarizer weight internally for tick-mark cleanup |
| `herbascan/processing/landmarks.py` | Keypoint morphometrics (apex/base angle, petiole/midvein length, lobes) **and** final per-leaf record assembly — borrows segmentation geometry via `segment_match.py` regardless of whether keypoints ran (Stage 5) |
| `herbascan/processing/segment_match.py` | `pick_best_segmentation` — IoU-matches a leaf detection to its Stage 3/4 mask; used by Stage 5 |
| `herbascan/processing/binarizer.py` | DocEnTR binarizer — label-crop legibility (Stage 6, off by default), not OCR |
| `herbascan/processing/overlay.py` | Annotated overlay images (Stage 7) — reads final state only, no feedback into measurements |
| `herbascan/processing/phenology.py` | Phenology flags + per-run CSV merge (Stage 8) |
| `herbascan/processing/censoring.py` | Archival-component redaction (Stage 9) |
| `herbascan/processing/segment_geometry.py` | `measure_polygon`/`apply_conversion` — Shapely-based geometry for Stage 4's Detectron2 masks and the live `/measure` endpoint; a **separate implementation** from `mask_postprocess.py`'s |
| `herbascan/io/model_manager.py` | Weight loading, auto-download from Hugging Face (`BlueSR/HerbaScan_Weights`) |
| `herbascan/io/project.py`, `directory.py` | `Project`/`ImageRecord` state, run directory layout |
| `herbascan/io/exporter.py` | `_write_csv` (leaf-only `MEASUREMENTS.csv`, from `record.measurements`) + `build_components_doc` (per-image, every component, `Data/Components/*.json`) — two different outputs, see "Data ingested" |
| `herbascan/api/main.py` | FastAPI app, mounts the 4 routers below |
| `herbascan/api/routers/jobs.py` | `/api/v1/jobs/upload`, `/api/v1/jobs`, results-file streaming |
| `herbascan/api/routers/resegment.py` | `/api/v1/digitisation/{job_id}/resegment` |
| `herbascan/api/routers/measure.py` | `/api/v1/measure` |
| `herbascan/api/auth.py` | `require_api_key` (inbound), `callback_headers` (outbound) |
| `herbascan/api/callbacks.py` | All outbound HTTP calls to Laravel — the integration contract |
| `herbascan/api/runner.py` | Runs the pipeline in a child process; parses the merged measurements CSV into `results_data` |
| `herbascan/api/config.py` | `Settings` (pydantic-settings), env var definitions |
| `herbascan/config/settings.py`, `device.py` | Pipeline config model + GPU/CPU device resolution |
| `configs/HerbaScan.yaml` | Default pipeline config — every stage toggle and model path |
| `docker/Dockerfile`, `docker/docker-compose.yml` | HerbaScan's own standalone compose; mirrored (not referenced) by this monorepo's `herbascan-api`/`herbascan-cli` services |
| `herbascan.py` | CLI entrypoint |

## Limitations / caveats

What the measurement approach itself cannot guarantee, independent of whether the
code is working exactly as intended:

- **px→cm conversion depends entirely on a ruler being present, detected, and
  correctly classified.** Without one, Stage 2 falls back to `poly_regressor.joblib`
  — a megapixel-based regressor, i.e. a rough heuristic estimate from image
  resolution alone, not a calibrated physical measurement. Nothing in the exported
  row distinguishes "measured against a real ruler" from "estimated from megapixels"
  beyond the `units`/`conversion_factor_applied` fields a downstream reader would
  have to know to check.
- **The reference-ruler matcher's quoted accuracy is from a very small validation
  set.** `configs/HerbaScan.yaml:113-117`'s own comment cites "~1.9% mean err vs
  ~54%" for the CLIP+LightGlue matcher vs. the fallback chain, from **19 images**
  dated 2026-07-25 — not a large-scale or independently-reproduced figure.
- **Landmark fields ship with no accuracy validation at all, by the module's own
  admission.** `detection.run_landmarks` defaults to `false` specifically because
  apex/base angle, petiole length, and lobe count "have zero ground truth to
  validate against" (`configs/HerbaScan.yaml:62-68`'s own comment) — even when a
  user opts in, those fields carry no stated error bound.
- **Segmentation quality is bounded by each model's own training distribution, which
  this repo doesn't report against herbarium sheets specifically.** Neither SAM-HQ's
  nor Detectron2's performance is validated here against a herbarium-specific
  ground truth set — box-prompted segmentation on an unusual sheet layout, heavy
  shadow, or an atypical leaf shape has no stated failure rate.
- **The two independent geometry-measurement code paths have never been
  cross-validated against each other or a hand-measured ground truth.** (See "Known
  gaps/gotchas" below for the mechanism.) That `mask_postprocess.py`'s OpenCV path
  and `segment_geometry.py`'s Shapely path "should" produce similar numbers is an
  assumption carried by the code's shared field names, not a measured agreement.
- **Phenology flags are a fixed detection-count threshold, not a validated
  classifier.** `is_fertile`/`has_leaves` cross a configured count
  (`phenology.minimum_reproductive_count`) of Stage 1's own detections — a sheet with
  exactly one blurry, misclassified reproductive-class box crosses the same
  threshold as one with ten clearly visible ones; there's no confidence weighting.

## Known gaps / gotchas

- **Two independent geometry implementations measure the same kind of thing.**
  `mask_postprocess.py::_build_annotation_from_mask` (plain OpenCV) measures every
  Stage 3 SAM-HQ mask; `segment_geometry.py::measure_polygon` (Shapely, "exact,
  sub-pixel accurate" per its own docstring) measures Stage 4's Detectron2 masks and
  the live `/measure` endpoint. A given leaf's `area`/`perimeter` can come from either
  one depending on whether Detectron2 produced a mask for its box that run — the two
  aren't guaranteed to agree to the same precision, and nothing surfaces which path
  produced a given row (only the fallback tag `"source": "sam_hq_fallback"` on the raw
  annotation, not on the exported CSV row).
- `herbascan/pipeline/pipeline.py`'s own module docstring (lines 10-19) is stale — lists
  9 stages and omits phenology/censoring; the real 10-stage sequence is only visible in
  `run()`'s log lines.
- `docs/API.md` (HerbaScan's own handover doc) is stale relative to the actual code:
  claims no auth is required anywhere and that `LARAVEL_CALLBACK_TOKEN` is unused (both
  false — see "Routes offered" above), and omits `/measure` and `/resegment` entirely.
  `docs/ARCHITECTURE.md` is accurate and current; trust that one if they disagree.
- Every stage method wraps its processing-module import in `try/except ImportError` and
  logs+skips — a missing optional dependency (not just Detectron2) silently degrades a
  stage's output rather than failing the run. Worth knowing when a result looks
  incomplete and nothing was logged loudly.
- The pipeline always runs in a spawned child process specifically because simultaneous
  ONNX+Detectron2+SAM-HQ+DocEnTR model loading can get OOM-killed by the OS with no
  Python exception — a design response to a real failure mode, not defensive boilerplate.
- `HERBASCAN_API_KEY` must be set identically on both sides by hand (see "Config" above)
  — the main repo's `docker-compose.yml` only auto-wires `LARAVEL_CALLBACK_TOKEN`
  through its root `.env`, not this one.
- Docker build is heavy (~11GB final image): `pip install detectron2` compiles CUDA ops
  per-core at build time, and `weights/` (multi-GB, gitignored) is either
  volume-mounted from the sibling repo or pulled from Hugging Face on first run.
