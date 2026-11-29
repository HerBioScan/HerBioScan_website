# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Herbarium specimen digitisation platform. Monorepo with four sub-projects:

| Directory | Stack | Port |
|---|---|---|
| `herbarium_digitisation/` | Laravel 12 + React 19 (Inertia) — main app | 8000 |
| `ai_service_identification/` | Python 3.11 / FastAPI — plant ID microservice | 8001 |
| `digitisation_pipeline/` | Python 3.11 / FastAPI — GLM-OCR + LLM pipeline (GPU required) | 8002 |
| `image_quality_check/` | Python 3.11 / FastAPI — image quality check (IQC) | 9001 |

Herbascan (leaf measurement, fork of LeafMachine2) lives in a **separate cloned repo** at port 9000.

---

## Running the Stack

### Quick start (all services)
```powershell
# From repo root
powershell -ExecutionPolicy Bypass -File .\start-dev.ps1
```
OCR pipeline and Herbascan are commented out in `start-dev.ps1` — start manually when needed.

### Manual per-service

**Main app** — run from `herbarium_digitisation/`:
```powershell
php artisan serve --host 0.0.0.0 --port 8000   # Laravel backend
npm run dev                                      # Vite + React frontend (port 5173)
php artisan queue:work --queue=iqc,default       # Queue worker (required for IQC)
php artisan reverb:start                         # WebSocket server (port 8080, required for real-time job status)
```

**AI identification** — from `ai_service_identification/`:
```powershell
.\.venv\Scripts\activate
python -m uvicorn app.main:app --reload --port 8001
```

**IQC** — from `image_quality_check/`:
```powershell
.\.venv\Scripts\Activate.ps1   # NOTE: start-dev.ps1 uses .venv; manual startup must match
uvicorn app.main:app --host 0.0.0.0 --port 9001 --reload
```

**OCR pipeline** — from `digitisation_pipeline/app/`:
```powershell
..\.ocr-venv\Scripts\Activate.ps1
python -m uvicorn app:app --reload --host 0.0.0.0 --port 8002   # GPU + models/glm-ocr required
```

### First-time setup (main app)
```powershell
cd herbarium_digitisation
composer install
npm install
cp .env.example .env          # then edit DB_*: the app runs on PostgreSQL (DB_CONNECTION=pgsql)
php artisan key:generate
php artisan migrate
php artisan db:seed
php artisan storage:link
```

### Real-data-only database (paper figures)
```powershell
php artisan migrate:fresh --seed --seeder=PaperFigureSeeder   # from herbarium_digitisation/ - wipes the DB it points at
```
Seeds only real data: the GBIF herbarium sheets plus the 30 real Herbascan jobs in `database/data/real_jobs/jobs.json`. It skips `PlantMeasurementSeeder`, `DemoLeafMeasurementSeeder` (both invent values) and `ExtractJobSeeder` (hand-written fake jobs). The default `DatabaseSeeder` is unchanged. The sheet images of the real jobs are not in the repo: run `python fetch_models.py --digitisation-samples` to get them.

**Measurement types.** `plant_measurements.component_type` is the Herbascan class (`leaf_whole`, `leaf_partial`). Herbascan sends it empty, so `PlantMeasurement::fillComponentTypes()` copies it from the matching `extract_job_components` row (`leaf_name` = `component_name`) after every ingest, import and in `RealDigitisationJobSeeder`; the migration `2026_11_30_000000` backfills old rows. The legacy `whole_leaf` is read as `leaf_whole`. `PlantMeasurementAggregationService` computes mean/SD/min/max for whole leaves only; partial leaves are counted, never averaged. `?verified=1` on `/species` and `/species/{id}` keeps only components whose review status is `confirmed` or `edited`.

**Leaf comparison** (`/species/{plantId}#leaf-comparison`, Panel B of the paper figure). Two groups side by side, each a region (default once any sheet has one) or country of the species' pipeline-segmented leaves, cut out of their sheet images with an SVG `clipPath` at one shared px/cm scale. Query: `compare_by=region|country`, `compare[]=Peninsular Malaysia&compare[]=Sarawak` (two at most; default = the two with most whole leaves), `country=Malaysia` (secondary filter: only that country's leaves, so two regions of one country can be compared), `partial=1` adds partial leaves as cutouts (never averaged), `verified=1` as above. Every leaf is the leaf of its own image, so it carries that sheet's region, locality and id. Leaf values and statistics are Herbascan's mask-based measurements (`plant_measurements`, joined by `component_name = leaf_name` within the job), the same as the species tiles; the component polygon only draws the cutout. A leaf with no measurement row is shown ("Not measured") but left out of the statistics (`unmeasured` in the group stats). Where the polygon covers less or more than 10% off the measured area a card shows "Outline ≠ mask": Herbascan's stored polygon can be one fragment of a mask split by a tape strip, so the cutout is then only part of the leaf measured. Code: `SpeciesController::leafComparison`, `PlantMeasurementAggregationService::leavesForPlant`/`groupStatistics`, `resources/js/components/leaf-comparison.tsx`; tests in `tests/Feature/LeafComparisonTest.php`.

**Species comparison** (`/species/compare?a={plantId}&b={plantId}`, Panel C of the paper figure; "Compare with…" on `/species/{id}`). Two species in one two-column grid so rows align. "Measured from specimen images": `plant_measurements` whole-leaf mean ± SD, range, n leaves, n sheets (same source as the leaf comparison; `?verified=1` as above; `region[]=Sarawak&region[]=Sabah&region[]=Kalimantan` restricts both species to those regions of the sheet, e.g. Borneo). Up to 4 representative whole-leaf cutouts per species (nearest the median area, one per sheet, outline within 10% of the mask), one shared scale bar. "From species descriptions" (leaf apex, margin, ... from `species_attributes`, differing rows highlighted, "not recorded" when a category is empty, glossary from `components/trait-info.tsx`) is only sent and shown when `SPECIES_DESCRIPTIONS_ENABLED=true` (`config/features.php`, default off until the source of `ground_truth.json` is confirmed); it is never measured by the pipeline. Unknown id or the same species twice renders a message, not an error. Code: `SpeciesCompareController`, `PlantMeasurementAggregationService::leafRecords`, `resources/js/pages/user/species-compare.tsx`; tests in `tests/Feature/SpeciesCompareTest.php`.

**Sheet location.** `herbarium_sheets.region` (indexed) is the state/island/country a sheet was collected in, `coordinates_approximate` marks a coordinate pair that 8 or more sheets share AND that lies within 0.5 degrees of a country or state/province centroid (CoordinateCleaner `countryref`, list in `database/data/centroids/`, see its README; sharing is counted over the whole mock-data file, `SheetLocation::centroidKeys`), `gbif_id` the GBIF occurrence. Rules in `app/Support/SheetLocation.php`; the GBIF mock sheets get them from `HerbariumSheetsSeeder`, sheets saved from OCR get `region` from the label, and `/map` hides approximate pins by default (`m_approx=0` shows them) and filters by `m_reg`. **Paper figure workflow** (sheet lists, image download, `php artisan figure:link-sheets <csv> [job]` which writes the GBIF record onto uploaded sheets): `docs/paper-figure/README.md`. Measurements belong to the sheet of the image they were measured on (component, else the filename prefix before `__leaf_`, else the job's only image), never to the job's first image.

---

## Frontend Commands (run from `herbarium_digitisation/`)

```powershell
npm run dev           # dev server
npm run build         # production build
npm run lint          # ESLint (auto-fix)
npm run lint:check    # ESLint (no fix)
npm run format        # Prettier (auto-fix)
npm run format:check  # Prettier (no fix)
npm run types:check   # TypeScript type check (no emit)
```

## PHP Commands

```powershell
./vendor/bin/pint              # PHP code style (Laravel Pint)
php artisan test               # PHPUnit test suite
php artisan optimize:clear     # clear all caches
php artisan migrate:fresh --seed  # reset DB
```

---

## Architecture

### Main app (`herbarium_digitisation/`)

**Backend — Laravel 12**
- Auth: Laravel Fortify with 2FA support (`app/Actions/Fortify/`, `app/Http/Controllers/Settings/TwoFactorAuthenticationController.php`)
- Inertia responses served from controllers; no separate API for the frontend
- Internal callback routes (in `routes/api.php`) protected by bearer-token middleware (`VerifyCallbackToken`, `VerifyIqcCallbackToken`, `VerifyOcrCallbackToken`, `VerifyColourCorrectionCallbackToken`) — called by microservices, not browsers. Herbascan has two: `.../jobs/{id}/status` (job lifecycle) and `.../jobs/{id}/resegment` (a re-segmentation finished; it must never change the job's status or measurements)
- Queue driver: database; queue names `iqc` and `default`. The `default` queue also runs the segmentation ingest and re-segment jobs, so a worker must be running for it
- **No guest access.** Every route except login/register/password reset/2FA, the signed `/scan` phone link, `broadcasting/auth`, framework routes and the bearer-token callbacks is behind `auth`; `tests/Feature/GuestRoutesAuditTest.php` fails on any other open route
- Real-time job status via Laravel Echo + Pusher/Reverb (`Events/DigitisationJobStatusUpdated.php`)

**Key services** (`app/Services/`):
- `DigitisationJobStateService` / `OcrJobStateService` / `ImageQualityCheckStateService` — state machines for async job lifecycles
- `OcrPipelineService` / `ImageQualityCheckService` — HTTP clients to microservices
- `UploadStorageService` / `DigitisationOutputArtifactService` — file management
- `ResultProcessingService` — post-processing OCR/NER results
- `HerbascanService` — HTTP client to Herbascan at port 9000 (`submitStoredImages`, `measure`, `resegment`, `downloadResultFile`)
- `ComponentIngestService` — loads Herbascan's per-sheet `Data/Components/*.json` into `extract_job_components` (queued, idempotent per sheet)
- `SegmentationEditService` / `SegmentationResegmentService` — reviewer changes (accept, delete, redraw, scale) and box corrections with re-segmentation

**Key models**: `ExtractJob` (primary digitisation job record — prefer this over `DigitisationJob`), `DigitisationJob` (separate model, relationship to `ExtractJob` unclear — do not conflate), `ExtractJobImage`, `ExtractJobArtifact`, `HerbariumSheets`, `PlantSpecies`, `Institutions`, `Inferences`, `PlantMeasurement`, `ExtractJobComponent` (one row per segmented component, pixel geometry authoritative), `AssociatedSpecies`, `DigitisationResult`

**Segmentation review** (`user/segmentation-review.tsx`, `SegmentationReviewController` / `SegmentationEditController`)
- Herbascan runs once per job without pausing; afterwards the reviewer checks it. Any signed-in user can read a job; only its owner or an admin can edit (`ExtractJob::isEditableBy`, 403 otherwise). Unreviewed sheets carry an `unreviewed` status in results and the CSV, but a job only reaches **Completed** once its metadata is saved to the catalogue and no sheet is left to review (sheets with no segmentation data count as reviewed).
- Job lifecycle (one rule everywhere): Pending start → In progress → In review → Completed, or Failed. Defined in `jobStage()` (`resources/js/lib/workflow-progress.ts`) and mirrored in SQL by `DigitisationController::JOB_CATEGORY_SQL` (job filter pills/counts) — change both together; `tests/Feature/JobStageTest.php` checks they agree. The digitisation stepper is Upload image → Extraction → Under review → Completed.
- Outline redraws call Herbascan `POST /api/v1/measure`; scale changes recompute cm from pixels with no call; box corrections are staged on the sheet and sent with `POST /api/v1/digitisation/{job}/resegment` (only the changed boxes, several sheets per call).
- Rules that must keep holding: `plant_measurements` rows are updated in place or appended, **never deleted** (`DigitisationController::outputs()` pairs rows with `callback_payload` by position); deleted components are hidden through `PlantMeasurement::withoutDeletedComponents()`; a replayed Herbascan completion callback must not re-import over reviewed data (`ExtractJob::hasReviewEdits()`).
- The PCD labelling tab, PCD retraining and the pause-for-box-review mode were removed. The migration `2026_10_19_000000_drop_pcd_labelling_and_retraining` archives the old PCD data to `storage/app/pcd-archive/` before dropping it.

**Frontend — React 19 + Inertia.js v2**
- Pages live in `resources/js/pages/` mirroring routes: `user/`, `auth/`, `settings/`
  - Notable user pages: `digitalisation.tsx`, `digitalisation1.tsx`, `job.tsx`, `history.tsx`, `identification.tsx`, `map.tsx`, `plantdetail.tsx`, `profile.tsx`
- Shared components in `resources/js/components/`; UI primitives in `components/ui/` (shadcn/Radix UI)
- **Wayfinder** generates type-safe TS route helpers in `resources/js/actions/` — regenerated on `npm run dev`; do not hand-edit
- Tailwind CSS v4 (via `@tailwindcss/vite`)
- React Compiler enabled via `babel-plugin-react-compiler`
- Maps: `react-leaflet` + `leaflet` in `user/map.tsx`

### Microservices

**AI identification** (`ai_service_identification/app/`): FastAPI + PyTorch model. `main.py` → `inference.py` → `model_loader.py`.

**OCR pipeline** (`digitisation_pipeline/app/`): FastAPI, single GLM-OCR service (`app.py`, GPU only): YOLO text-region detect → concat crops → GLM-OCR (`glm_pipeline.py`, weights in `models/glm-ocr`) → `Classifier` (`multistage.py`, Pass 1 regex/taxonomy + Pass 2 guided LLM via Ollama). Async callbacks to Laravel via `OCR_CALLBACK_URL`. `cuda_check.py` verifies GPU. No engine selection — Laravel sends no `ocr_engine`/`fallback_policy`.

**IQC** (`image_quality_check/app/main.py`): FastAPI. Dispatched via Laravel queue job `DispatchImageQualityCheckJob`. Sends async callback to Laravel.

---

## Key Environment Variables (`.env` in `herbarium_digitisation/`)

| Variable | Purpose |
|---|---|
| `HERBASCAN_SERVICE_URL` | Herbascan microservice (default: `http://127.0.0.1:9000`) |
| `IQC_SERVICE_URL` | IQC microservice (default: `http://127.0.0.1:9001`) |
| `OCR_PIPELINE_URL` | OCR microservice (default: `http://127.0.0.1:8002`) |
| `IDENTIFICATION_API_URL` | Plant ID microservice (default: `http://127.0.0.1:8001`) |
| `QUEUE_CONNECTION` | `database` (requires queue worker running) |

When running on a LAN/hotspot, update `vite.config.ts` `server.origin` and `hmr.host` to the server's IP (raw IP, no stray spaces — a malformed value here silently breaks LAN asset loading).

**Phone/QR scan can't reach server (port 8000):** symptom is the Wi-Fi network profile showing as `Public` (`Get-NetConnectionProfile`) while the firewall rule "Laravel Dev Server (8000)" only allows `Private` — Public silently drops the inbound connection. Fix in an **elevated** PowerShell (plain user shell fails with a permission error):
```powershell
Set-NetConnectionProfile -InterfaceAlias 'Wi-Fi 2' -NetworkCategory Private
```
Replace `'Wi-Fi 2'` with the actual `InterfaceAlias` from `Get-NetConnectionProfile` if different.

---

## CI

CI workflows not yet present on all branches. Run locally before merging:
```powershell
npm run lint:check && npm run types:check   # frontend (from herbarium_digitisation/)
php artisan test                            # backend (from herbarium_digitisation/)
```

---

## Security Notes

- Callback middleware (`VerifyCallbackToken`, `VerifyIqcCallbackToken`, `VerifyOcrCallbackToken`, `VerifyColourCorrectionCallbackToken`) verifies `Authorization: Bearer` via `hash_equals` — do not disable; was previously bypassed for local dev
- `config/services.php` key names: `herbascan`, `image_quality_check`, `ocr_pipeline` (not `lm2`/`iqc`/`ocr`)
- `digitisation_pipeline/app/app.py` requires explicit `load_dotenv()` — dotenv is installed but was not called before; `.env` was silently ignored
- Do not edit `start-dev.ps1` for security/config changes — dev testing launcher only
- Herbascan callback token (`HERBASCAN_CALLBACK_TOKEN`) not yet wired in that repo — see README Security section for handoff steps
- Herbascan's `HERBASCAN_API_KEY` (Laravel -> Herbascan, for `measure` and `resegment`) fails closed when unset
