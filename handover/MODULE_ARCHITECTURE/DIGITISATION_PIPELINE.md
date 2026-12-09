# Digitisation Pipeline

Template module doc — see [`README.md`](README.md) for how this folder is organised.
Covers the full specimen-sheet ingestion flow: `herbarium_digitisation` (Laravel + React,
orchestration/UI) and `digitisation_pipeline` (Python, FastAPI, port 8002 — OCR +
classification). Chronological trace of the same flow: [`../DATAFLOW.md`](../DATAFLOW.md) §1.

## Overview

Upload → Image Quality Check (IQC) → Colour Correction (CC) → dual submission
(OCR + HerbaScan segmentation) → human review/edit → publish to `herbarium_sheets`.
Each stage after upload is individually toggleable by an admin
(`PipelineSetting`, see `project-pipeline-toggles` memory) and, for the dual-submission
step, individually failable — a down/disabled service never blocks the other.

Three systems cooperate:

- **`herbarium_digitisation`** (this repo, Laravel) — owns the job lifecycle, storage,
  the review UI, and calls out to the other two as HTTP services.
- **`digitisation_pipeline`** (this repo, Python/FastAPI) — GLM-OCR + the Pass1/Pass2
  classifier. Called by `OcrPipelineService`.
- **HerbaScan** — sheet segmentation (label/specimen/ruler crops, measurements).
  Sibling repo at `../HerBioScan-Segmentation`, *not* part of this monorepo; built/run via the
  `herbascan` Docker Compose profile. Called by `HerbascanService`, talked back to
  via signed callbacks under `/api/internal/herbascan/jobs`.

## How it's built

### `herbarium_digitisation` (Laravel)

Job-oriented: an `ExtractJob` row tracks a batch of uploaded images through IQC → CC →
OCR/HerbaScan, with per-image status. IQC and CC run as queued jobs (`iqc`, `cc` queues);
OCR and HerbaScan submission is inline (not queued) but both legs are async themselves —
each calls back to a signed internal API route when done. HerbaScan's segmentation
results additionally drive a small job chain (`IngestSegmentationComponentsJob` →
`PersistSegmentedArtifactsJob` → `SyncComponentCropsJob`) as components land, and a
separate manual re-segmentation flow (`SegmentationResegmentService` +
`SubmitResegmentJob`/`ApplyResegmentResultJob`) from the review UI.

### `digitisation_pipeline` (Python, FastAPI)

Not a package — every file is a bare top-level module. Cross-module imports must be
plain (`import config`), not relative (`from . import config`), **except** within
`stages/`. (See `project-multistage-classifier` memory.)

- `app/app.py` — FastAPI entrypoint, upload handling, the GLM-OCR run loop.
- `app/glm_pipeline.py` — the GLM-OCR image path (`process_image`).
- `app/models.py` — loads GLM-OCR (4-bit quantized + LoRA adapter). **GPU required** —
  CPU fallback silently "freezes the machine" per [`../ARCHITECTURE.md`](../ARCHITECTURE.md).
- `app/multistage.py` — orchestrates the 2-pass classifier (`Classifier.run()`), called
  from both OCR paths.
- `app/config.py` — shared config, imported by nearly every other module here.
- `app/stages/schema.py` — shared data contract (`Pass1Result`, candidate types)
  between all 4 stage files.
- `app/stages/pass1_regex.py` — deterministic regex date/field extraction, no LLM.
- `app/stages/pass1_crosscheck.py` — fuzzy taxonomy cross-check against Postgres
  `wfo_names`/`wfo_taxa`/`wfo_synonyms`.
- `app/stages/pass1_tagger.py` — merges Pass 1 regex + crosscheck candidates.
- `app/stages/pass2_llm.py` + `llm_client.py` — single guided Ollama call, prompted
  with Pass 1 hints + a Chroma "categorization guide".
- `app/stages/guide.py` + `app/build_guide_index.py` — builds the Chroma
  categorization-guide index at image **build** time (deterministic, no runtime
  network dependency).

### Image Quality Check (IQC)

Model-free accept/reject gate run immediately after upload, before colour correction.
Treated as an opaque HTTP service from this repo's side — see
`ImageQualityCheckService.php` for the contract. Full module doc, including its
per-image evaluation logic and callback contract: [`IMAGE_QUALITY_CHECK.md`](IMAGE_QUALITY_CHECK.md).

### Colour Correction (CC)

Pure enrichment step, auto-dispatched from IQC's success path, never gates the main
job. Treated as an opaque HTTP service from this repo's side — see
`ColourCorrectionService.php` for the contract. Full module doc, including the
6-step card-detection/correction pipeline and the archive-then-decision-downgrade
behaviour: [`COLOUR_CORRECTION.md`](COLOUR_CORRECTION.md).

### HerbaScan (external)

Segments the sheet image into components (label, specimen, ruler, etc.) and derives
measurements. Treated as an opaque HTTP service from this repo's side — see
`HerbascanService.php` for the contract, and `docker-compose.yml` (`herbascan-api`/
`herbascan-cli`, `herbascan` profile) for how it's run alongside this stack. Full
module doc, including its 10-stage pipeline and the exact callback contract:
[`HERBASCAN.md`](HERBASCAN.md).

## Data ingested

- **Into `digitisation_pipeline`** — `POST /api/v1/jobs/upload` (multipart): `job_id`,
  `image_manifest` (JSON array of `{stored_path, original_filename}` per image),
  one or more `images` files, `callback_base_url`. Size/count-capped
  (`OCR_MAX_FILE_BYTES`, `OCR_MAX_FILES`) to stop a single request exhausting
  memory/disk. Streamed to disk before processing starts (a failed file mid-batch
  cleans up everything already saved for that request).
- **Into IQC/CC** — the accepted/original image, one request per image; both are
  non-blocking enrichment (CC failure only sets `cc_status = 'failed'`, never blocks
  the rest of the pipeline — the corrected image is for display/the herbarium record
  only, OCR and HerbaScan always read the original upload).
- **Into HerbaScan** — the original sheet image, via `HerbascanService::submitStoredImages()`.
- **Into `herbarium_sheets`** (the terminal sink) — `HerbariumSheetIngestionService::publishFromImage()`
  resolves species via `PlantSpeciesResolutionService`, coordinates via
  `GeonamePlaceLookupService` (geoname fallback when OCR's coordinates are missing/invalid,
  re-resolved from the *current*, possibly human-edited, fields), and parses the
  collection date via `PartialDate`. One row per image; an unresolved species no longer
  blocks ingestion (`plant_id` nullable, warning surfaced instead).

## Routes offered

### `herbarium_digitisation` — user-facing (`routes/web.php`, `auth`-gated)

| Method          | Route                                                                                 | Controller                                        | Purpose                                                       |
| --------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------- |
| GET             | `/digitisation`                                                                     | `DigitisationController::index`                 | Upload/landing page                                           |
| POST            | `/digitisation`                                                                     | `DigitisationController::store`                 | Create job, store files                                       |
| GET             | `/api/digitisation/jobs`                                                            | `DigitisationController::jobsSummary`           | List jobs                                                     |
| GET             | `/api/digitisation/jobs/{externalJobId}/status`                                     | `DigitisationController::status`                | Poll job/image status                                         |
| POST            | `/api/digitisation/jobs/{externalJobId}/submit`                                     | `DigitisationController::submitAcceptedBatch`   | Dual OCR+HerbaScan submission point                           |
| POST            | `/api/digitisation/jobs/{externalJobId}/retry`                                      | `DigitisationController::retryFailedJob`        | Retry a failed job                                            |
| DELETE          | `/api/digitisation/jobs/{externalJobId}`                                            | `DigitisationController::destroyPendingReview`  | Discard a pending-review job                                  |
| GET             | `/api/digitisation/jobs/{externalJobId}/ocr-results`                                | `DigitisationController::ocrResults`            | Fetch OCR output for review                                   |
| GET             | `/api/digitisation/jobs/{externalJobId}/outputs`                                    | `DigitisationController::outputs`               | Fetch job outputs                                             |
| GET             | `/api/digitisation/jobs/{externalJobId}/images/{imageId}/preview`                   | `DigitisationController::imagePreview`          | Original image preview                                        |
| GET             | `/api/digitisation/jobs/{externalJobId}/images/{imageId}/corrected-preview`         | `DigitisationController::correctedImagePreview` | CC'd image preview                                            |
| POST            | `/api/digitisation/jobs/{externalJobId}/images/{imageId}/details`                   | `DigitisationController::saveImageDetails`      | **Publish step** — triggers `herbarium_sheets` write |
| PATCH           | `/api/digitisation/jobs/{externalJobId}/images/{imageId}/correction`                | `DigitisationController::saveImageCorrection`   | Human-edit OCR fields                                         |
| DELETE          | `/api/digitisation/jobs/{externalJobId}/images/{imageId}/herbarium-sheet`           | `DigitisationController::removeHerbariumSheet`  | Unpublish a sheet                                             |
| GET/POST        | `/digitisation/{job}/results/...`, `/api/digitisation/{job}/results/...`          | `DigitisationResultController`                  | Result download/show/store                                    |
| GET             | `/digitisation/jobs/{externalJobId}/segmentation`, `/api/segmentation-review/...` | `SegmentationReviewController`                  | HerbaScan segmentation review UI + data                       |
| POST/PUT/DELETE | `/api/segmentation-review/{externalJobId}/images/{imageId}/...`                     | `SegmentationEditController`                    | Accept/reopen/edit segmentation components, manual re-segment |

### `herbarium_digitisation` — internal callbacks (`routes/api.php`, signed-token middleware)

| Method | Route                                                   | Controller                                      | Called by                            |
| ------ | ------------------------------------------------------- | ----------------------------------------------- | ------------------------------------ |
| POST   | `/api/internal/herbascan/jobs/{jobId}/status`         | `DigitisationJobCallbackController::status`   | HerbaScan                            |
| POST   | `/api/internal/herbascan/jobs/{jobId}/resegment`      | `DigitisationResegmentCallbackController`     | HerbaScan (manual re-segment result) |
| POST   | `/api/internal/iqc/jobs/{jobId}/status`               | `ImageQualityCheckCallbackController::status` | IQC service                          |
| POST   | `/api/internal/colour-correction/jobs/{jobId}/status` | `ColourCorrectionCallbackController::status`  | CC service                           |
| POST   | `/api/internal/ocr/jobs/{jobId}/status`               | `OcrJobCallbackController::status`            | `digitisation_pipeline`            |

### `digitisation_pipeline` (FastAPI, port 8002)

| Method | Route                   | Purpose                                                                                                                                                                               |
| ------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/health`             | Liveness check                                                                                                                                                                        |
| POST   | `/api/v1/jobs/upload` | Accepts a batch, runs GLM-OCR + the Pass1/Pass2 classifier in a background task, calls back to `callback_base_url` (or `OCR_CALLBACK_URL`) with `llm_verified` fields per image |

## Key files

| File                                                                                                                    | Responsibility                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `app/Services/DigitisationIngestionService.php`                                                                       | Job creation, file storage, kicks off IQC (or auto-accepts if IQC disabled)                       |
| `app/Http/Controllers/DigitisationController.php`                                                                     | Job status/review endpoints; `submitAcceptedBatch()` is the dual OCR+HerbaScan submission point |
| `app/Jobs/DispatchImageQualityCheckJob.php`                                                                           | Queued (`iqc`), calls `ImageQualityCheckService`                                              |
| `app/Jobs/DispatchColourCorrectionJob.php`                                                                            | Queued (`cc`), calls `ColourCorrectionService`; non-blocking enrichment                       |
| `app/Services/OcrPipelineService.php`                                                                                 | HTTP client for the `digitisation-pipeline` microservice (port 8002)                            |
| `app/Services/HerbascanService.php`                                                                                   | HTTP client for the HerbaScan segmentation microservice (port 9000)                               |
| `app/Jobs/IngestSegmentationComponentsJob.php`, `PersistSegmentedArtifactsJob.php`, `SyncComponentCropsJob.php`   | Handle HerbaScan's segmentation results as they land                                              |
| `app/Services/SegmentationResegmentService.php` + `app/Jobs/SubmitResegmentJob.php`/`ApplyResegmentResultJob.php` | Manual re-segmentation flow from the review UI                                                    |
| `app/Services/HerbariumSheetIngestionService.php`                                                                     | Publishes OCR-edited image details into `herbarium_sheets` (one row per image)                  |
| `app/Services/PlantSpeciesResolutionService.php`                                                                      | Species name → `plant_species` resolution, used by both ingestion and identification           |
| `app/Services/GeonamePlaceLookupService.php`                                                                          | Locality/country text → lat/lon fallback when OCR coordinates are missing/invalid                |
| `app/Models/PipelineSetting.php`                                                                                      | Singleton row, admin on/off toggles for IQC/CC/OCR/HerbaScan                                      |
| `digitisation_pipeline/app/app.py`                                                                                    | FastAPI entrypoint, GLM-OCR run loop (`_run_image`)                                             |
| `digitisation_pipeline/app/glm_pipeline.py`                                                                           | GLM-OCR image path (`process_image`)                                                            |
| `digitisation_pipeline/app/models.py`                                                                                 | Loads GLM-OCR, 4-bit quantized + LoRA adapter (GPU required)                                      |
| `digitisation_pipeline/app/multistage.py`                                                                             | Orchestrates the 2-pass classifier (`Classifier.run()`)                                         |
| `digitisation_pipeline/app/config.py`                                                                                 | Shared config — imported by nearly every other module here                                       |
| `digitisation_pipeline/app/stages/*.py`                                                                               | 4-stage classifier — see "How it's built" above                                                  |

Verified via `pydeps` import graph (see conversation history for the raw graph; not
checked into the repo — regenerate with `pydeps digitisation_pipeline/app --show-dot`
if needed, no system install required beyond `pip install pydeps` in a throwaway venv).
