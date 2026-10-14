# Project Documentation

> Herbarium Specimen Digitisation Platform — COS40005 Computing Technology Project A

---

## Table of Contents

1. [Overview](#1-overview)
2. [Repository Structure](#2-repository-structure)
3. [Architecture](#3-architecture)
4. [Component Reference](#4-component-reference)
5. [Setup & Installation](#5-setup--installation)
6. [Running the Project](#6-running-the-project)
7. [Testing](#7-testing)
8. [Deployment](#8-deployment)
9. [Developer Guide](#9-developer-guide)
10. [Glossary](#10-glossary)
11. [Maintenance Notes](#11-maintenance-notes)
12. [Quick Start](#12-quick-start)

---

## 1. Overview

### What It Does

This platform allows researchers and museum staff to **digitise herbarium specimens** — dried plant samples mounted on sheets. Users upload photographs of specimen sheets; the system automatically:

1. Checks image quality (blur, resolution, exposure)
2. Passes accepted images through Herbascan for plant measurement extraction
3. Runs OCR (Optical Character Recognition) to extract text from label areas
4. Uses AI/NER (Named Entity Recognition) to parse species names, collector names, localities, and dates from the raw OCR text
5. Optionally verifies extracted data with an LLM
6. Saves structured records to a database

A second, independent feature lets users **identify plant species** by uploading a photo; a CLIP-based AI model returns the top matching species with confidence scores and a visual attention heatmap.

### Who It Is For

- **Primary users**: Herbarium curators, botanists, and research staff who manage large collections of physical specimens
- **Secondary audience**: Computer Science project assessors and developers maintaining the system

### The Problem It Solves

Manually transcribing label data from thousands of herbarium sheets is slow, error-prone, and expensive. This platform automates the most time-consuming steps, producing structured digital records that can be searched, mapped, and analysed.

### High-Level Architecture

The system is a **monorepo** with one web application and four microservices. All microservices are independent Python processes. The web application orchestrates them over HTTP and receives results via async callbacks.

```
+----------------------+
|   Browser / User     |
+----------+-----------+
           |  ^ HTTP / WebSocket + push updates
           v  |
+-----------------------------------------------+
|        Laravel 12 + React 19                  |
|        herbarium_digitisation                  |
|        Port 8000 (backend) / 5173 (Vite)      |
+----+----------+---------------+---------------+
     |          |               |               |
 reads/   dispatch          broadcast        HTTP POST
 writes   jobs              events           images (direct)
     |          |               |               |
     v          v               v               |
+--------+  +--------+  +-------------+        |
| MySQL  |  | Queue  |  | Reverb      |        |
|   DB   |  | Worker |  | WS :8080    |        |
+--------+  +---+----+  +------+------+        |
                |               |               |
                | HTTP POST     | push          |
                | images        | updates       |
                |               v               |
                |         Browser / User        |
                v                               |
  +---------------------+   POST callback       |
  | Image Quality Check |---------------------->+
  | :9001               |                       |
  +---------------------+                       |
                                                |
  +---------------------+   POST callback       |
  | Herbascan :9000     |---------------------->+
  | (separate repo)     |                       |
  +---------------------+                       |
                                                |
  +---------------------+   POST callback       |
  | OCR Pipeline        |---------------------->+
  | :8002               |                       |
  +---------------------+                       |
                                                |
  +---------------------+   predictions         |
  | Plant ID Service    |---------------------->+
  | :8001               |
  +---------------------+
```

---

## 2. Repository Structure

```
COS40005_Computing_Technology_Project_A/
│
├── herbarium_digitisation/        # Main web application (Laravel + React)
├── ai_service_identification/     # Plant species AI (Python/FastAPI)
├── digitisation_pipeline/         # OCR + NER + LLM pipeline (Python/FastAPI)
├── image_quality_check/           # Image quality checker (Python/FastAPI)
│
├── start-dev.ps1                  # One-command dev environment launcher
├── CLAUDE.md                      # Claude Code project notes
├── DOCUMENTATION.md               # This file
└── README.md                      # Basic setup notes
```

> **Herbascan** (fork of LeafMachine2) lives in a separate repository cloned alongside this one. It is not inside this monorepo.

### herbarium_digitisation/ (main app)

```
herbarium_digitisation/
├── app/
│   ├── Actions/Fortify/           # Auth action classes (register, update password, etc.)
│   ├── Events/                    # Broadcastable events (job status changes)
│   ├── Http/
│   │   ├── Controllers/           # Route handlers (see Component Reference)
│   │   └── Middleware/            # Request guards (token verification, appearance)
│   ├── Jobs/                      # Queued background jobs
│   ├── Models/                    # Eloquent database models
│   └── Services/                  # Business logic classes
│
├── config/                        # Laravel configuration files
├── database/
│   ├── migrations/                # Database schema versioning
│   └── seeders/                   # Test/sample data
│
├── resources/
│   ├── js/
│   │   ├── pages/                 # React page components (one per route)
│   │   │   ├── auth/              # Login, register, 2FA, password reset
│   │   │   ├── user/              # Main app pages (dashboard, digitisation, map, etc.)
│   │   │   └── settings/          # User settings pages
│   │   ├── components/            # Reusable React components
│   │   │   └── ui/                # Primitive UI elements (button, card, dialog, etc.)
│   │   ├── actions/               # Auto-generated Wayfinder route helpers — DO NOT EDIT
│   │   ├── layouts/               # Page layout wrappers
│   │   └── lib/                   # Utility functions
│   └── views/                     # Blade templates (minimal — mostly app.blade.php)
│
├── routes/
│   ├── web.php                    # Browser-facing routes
│   ├── api.php                    # Microservice callback routes (token-protected)
│   ├── settings.php               # User settings routes
│   └── channels.php               # WebSocket broadcast channel definitions
│
├── .env.example                   # Template for environment configuration
├── composer.json                  # PHP dependencies
├── package.json                   # Node/JS dependencies
└── vite.config.ts                 # Frontend build configuration
```

### ai_service_identification/

```
ai_service_identification/
├── app/
│   ├── main.py                    # FastAPI app + endpoints
│   ├── inference.py               # CLIP model inference logic
│   └── model_loader.py            # Model + embedding loading
├── requirements.txt
└── .venv/                         # Python virtual environment
```

### digitisation_pipeline/

```
digitisation_pipeline/
├── app/
│   ├── app.py                     # FastAPI app (GLM-OCR, GPU-only)
│   ├── glm_pipeline.py            # YOLO region detect + crop concat + GLM-OCR
│   ├── models.py                  # Loads YOLO + GLM model (optional LoRA adapter)
│   ├── multistage.py              # Classifier: Pass 1 regex/taxonomy + Pass 2 guided LLM
│   ├── stages/                    # Pass 1 / Pass 2 / guide / LLM client stages
│   └── cuda_check.py              # Verify GPU availability
├── requirements.txt
└── .ocr-venv/                     # Python virtual environment
```

### image_quality_check/

```
image_quality_check/
├── app/
│   └── main.py                    # FastAPI app + quality checks
├── requirements.txt
└── .venv/                         # Python virtual environment
```

---

## 3. Architecture

### Data Flow — Digitisation Pipeline

```
  User        Laravel      Queue       IQC        Herbascan      OCR        MySQL
  (Browser)               Worker     :9001         :9000        :8002
     |            |          |          |              |           |           |
     |--POST /digitalisation (upload images)---------->|           |           |
     |            |          |          |              |           |           |
     |            |          |          |              |     Create ExtractJob +|
     |            |------------------------------------------------+---------->|
     |            |          |          |              |           |   ExtractJobImages
     |            |          |          |              |           |           |
     |            |--Dispatch DispatchImageQualityCheckJob-------->|           |
     |            |          |          |              |           |           |
     |            |          |--POST /api/v1/jobs/upload (images)->|           |
     |            |          |          |              |           |           |
     |            |<---------POST /api/internal/iqc/jobs/{id}/status           |
     |            |          |          | (callback)   |           |           |
     |            |--Update iqc_status, accepted/rejected counts-------------->|
     |<-----------Broadcast status via WebSocket (Reverb)          |           |
     |            |          |          |              |           |           |
     |--POST /digitalisation/jobs/{id}/submit (accept images)      |           |
     |            |          |          |              |           |           |
     |            |--POST images for leaf measurement-------------->|           |
     |            |<---------POST /api/internal/herbascan/jobs/{id}/status     |
     |            |          |          |         (callback)       |           |
     |            |--Update job status + measurements----------------------------------->|
     |            |          |          |              |           |           |
     |            |--POST /api/v1/jobs/upload (images + engine choice)-------->|
     |            |<-------------------------------POST /api/internal/ocr/jobs/{id}/status
     |            |          |          |              |      (callback)       |
     |            |--Update ocr_status, store result files------------------->|
     |            |          |          |              |           |           |
     |--GET /api/digitisation/jobs/{id}/outputs        |           |           |
     |<-----------Return structured JSON results       |           |           |
```

### Data Flow — Plant Identification

```
  User (Browser)         Laravel            AI Service :8001       MySQL
        |                   |                      |                  |
        |--POST /api/identify (image)------------->|                  |
        |                   |--POST /predict (image)-------->|        |
        |                   |<-------[{species, confidence, ...}]-----|
        |<--Return predictions                     |                  |
        |                   |                      |                  |
        |--POST /api/inference/save                |                  |
        |                   |--Create Inference record--------------->|
```

### State Machine — ExtractJob

Every digitisation job moves through these states. Invalid transitions are rejected by `DigitisationJobStateService`.

```
                        [Job Created]
                             |
                             v
                        +---------+
                        | pending |
                        +---------+
                        /         \
        IQC accepted   /           \ IQC failed
                      v             v
               +----------+     +--------+
               | accepted |     | failed | <---+
               +----------+     +--------+     |
                    |                          |
        Processing  |                          | Pipeline
        started     v                          | error
               +---------+                    |
               | running |--------------------+
               +---------+
                    |
    All pipeline    |
    stages done     v
               +-----------+
               | completed |
               +-----------+
```

IQC and OCR each have their own parallel status fields (`iqc_status`, `ocr_status`) that follow the same pattern.

### WebSocket / Real-Time Updates

Laravel Reverb runs a WebSocket server on port 8080. When any job status changes, `DigitisationJobStatusUpdated` fires and broadcasts to a private channel named `digitisation.user.{user_id}`. The React frontend (`job.tsx`) subscribes via Laravel Echo and updates the UI without polling. A fallback polling loop (every 4 seconds) also exists for environments where WebSocket is unavailable.

### Queue System

The Laravel queue uses the `database` driver. Jobs are stored in the `jobs` database table. Two named queues are used:

| Queue | Purpose |
|-------|---------|
| `iqc` | Image quality check submission |
| `default` | General purpose jobs |

The queue worker must be running for IQC to work: `php artisan queue:work --queue=iqc,default`

### Authentication

Laravel Fortify handles authentication. Features enabled:
- Email/password login and registration
- Email verification
- Two-factor authentication (TOTP)
- Password reset

Microservice callbacks bypass browser auth and use per-service bearer tokens validated by dedicated middleware classes.

---

## 4. Component Reference

### 4.1 Web Routes

#### Browser Routes (`routes/web.php`)

| Method | Path | Handler | Purpose |
|--------|------|---------|---------|
| GET | `/` | → dashboard page | Redirect or welcome |
| GET | `/identification` | → identification page | Plant ID feature |
| GET | `/digitalisation1` | → digitalisation1 page | Upload flow entry |
| GET | `/map` | → map page | Specimen map view |
| GET | `/plantdetail` | → plantdetail page | Species detail |
| GET | `/job` | → job page | Job status monitor |
| GET | `/history` | → history page | Job history |
| GET | `/profile` | → profile page | User profile |
| POST | `/api/identify` | `PredictController@identify` | Run AI plant ID |
| POST | `/api/heatmap` | `PredictController@heatmap` | Generate attention map |
| POST | `/api/inference/save` | `PredictController@store` | Save inference result |
| GET | `/api/history` | `PredictController@history` | Inference history |
| GET | `/herbarium-sheets` | `MapController@getSpecimens` | Specimen map data |
| GET | `/plant-details` | `DetailsController@show` | Plant detail lookup |
| GET | `/digitalisation` | `DigitisationController@index` | Digitisation upload UI |
| POST | `/digitalisation` | `DigitisationController@store` | Submit images |
| GET | `/api/digitisation/jobs` | `DigitisationController@jobsSummary` | List recent jobs |
| GET | `/api/digitisation/jobs/{id}/status` | `DigitisationController@status` | Job status |
| POST | `/api/digitisation/jobs/{id}/submit` | `DigitisationController@submitAcceptedBatch` | Accept IQC-passed images |
| GET | `/api/digitisation/jobs/{id}/ocr-results` | `DigitisationController@ocrResults` | Raw OCR data |
| GET | `/api/digitisation/jobs/{id}/outputs` | `DigitisationController@outputs` | Final output files |
| GET | `/api/digitisation/jobs/{id}/images/{imgId}/preview` | `DigitisationController@imagePreview` | Image preview |
| POST | `/api/digitisation/jobs/{id}/images/{imgId}/details` | `DigitisationController@saveImageDetails` | Save per-image data |

#### Microservice Callback Routes (`routes/api.php`)

These are **not** browser routes. Only microservices call them, using bearer tokens.

| Method | Path | Handler | Caller |
|--------|------|---------|--------|
| POST | `/internal/herbascan/jobs/{id}/status` | `DigitisationJobCallbackController@status` | Herbascan |
| POST | `/internal/iqc/jobs/{id}/status` | `ImageQualityCheckCallbackController@status` | IQC service |
| POST | `/internal/ocr/jobs/{id}/status` | `OcrJobCallbackController@status` | OCR pipeline |

#### Settings Routes (`routes/settings.php`)

| Method | Path | Handler |
|--------|------|---------|
| GET/PATCH | `/settings/profile` | `Settings/ProfileController` |
| DELETE | `/settings/profile` | `Settings/ProfileController@destroy` |
| GET/PUT | `/settings/password` | `Settings/PasswordController` |
| GET | `/settings/appearance` | Inertia render |
| GET | `/settings/two-factor` | `Settings/TwoFactorAuthenticationController@show` |

---

### 4.2 Controllers

#### `DigitisationController`

**Location:** `herbarium_digitisation/app/Http/Controllers/DigitisationController.php`

The central controller for the digitisation workflow.

**Key actions:**
- `store()` — Creates an `ExtractJob`, stores uploaded images via `UploadStorageService`, dispatches `DispatchImageQualityCheckJob`
- `submitAcceptedBatch()` — After user confirms IQC results, forwards accepted images to Herbascan and OCR pipeline
- `status()` — Returns current job status (used by polling and initial page load)
- `outputs()` — Returns artifact list and result JSON for completed jobs
- `imagePreview()` — Streams an uploaded image file to the browser

**Dependencies:** `DigitisationJobStateService`, `OcrPipelineService`, `UploadStorageService`, `DigitisationOutputArtifactService`

---

#### `PredictController`

**Location:** `herbarium_digitisation/app/Http/Controllers/PredictController.php`

Handles plant species identification.

**Key actions:**
- `identify()` — Forwards the uploaded image to `IDENTIFICATION_API_URL` (port 8001), returns predictions
- `heatmap()` — Requests Grad-CAM++ heatmap from AI service
- `store()` — Saves a selected inference result to the `Inferences` table
- `history()` — Returns the authenticated user's past inferences

---

#### `Api/DigitisationJobCallbackController`

**Location:** `herbarium_digitisation/app/Http/Controllers/Api/DigitisationJobCallbackController.php`

Receives Herbascan callbacks. Calls `DigitisationJobStateService::transition()` to update job state and triggers downstream OCR if the job reached the `completed` step.

---

#### `Api/ImageQualityCheckCallbackController`

Receives IQC callbacks. Updates `iqc_status`, `accepted_images_count`, `rejected_images_count` on the `ExtractJob`.

---

#### `Api/OcrJobCallbackController`

Receives OCR pipeline callbacks. Updates `ocr_status`, stores result file paths, calls `ResultProcessingService` to import structured data into the database.

---

### 4.3 Models

#### `ExtractJob`

**Location:** `herbarium_digitisation/app/Models/ExtractJob.php`  
**Table:** `extract_jobs`

The **primary record** for a digitisation session.

| Field | Type | Purpose |
|-------|------|---------|
| `job_name` | string | Human-readable name |
| `external_job_id` | string | ID shared with microservices |
| `status` | string | Main job state (pending/accepted/running/completed/failed) |
| `iqc_status` | string | IQC sub-status |
| `ocr_status` | string | OCR sub-status |
| `ocr_engine` | string | Audit field; always `glm` (default) |
| `accepted_images_count` | int | Images IQC approved |
| `rejected_images_count` | int | Images IQC rejected |
| `iqc_summary` | JSON | IQC result detail per image |
| `result_files` | JSON | Paths to output files |
| `error_message` | string | Last error |

**Relationships:**
- `user()` → `User` (BelongsTo)
- `images()` → `ExtractJobImage` (HasMany)
- `artifacts()` → `ExtractJobArtifact` (HasMany)
- `measurements()` → `PlantMeasurement` (HasMany)

**Key methods:**
- `isTerminal()` — true if status is `completed` or `failed`
- `canImportResults()` — true if job completed and results not yet imported
- `hasImportedResults()` — true if `results_imported_at` is set

---

#### `ExtractJobImage`

**Location:** `herbarium_digitisation/app/Models/ExtractJobImage.php`

One row per uploaded image within a job.

| Field | Purpose |
|-------|---------|
| `stored_path` | Server file path |
| `original_filename` | Original upload name |
| `accepted_for_submission` | Whether IQC approved it |
| `normalized_rotation` | EXIF-corrected rotation applied |

---

#### `ExtractJobArtifact`

**Location:** `herbarium_digitisation/app/Models/ExtractJobArtifact.php`

Output files produced by the digitisation pipeline (e.g., annotated images, result JSONs).

| Field | Purpose |
|-------|---------|
| `path` | File path on disk |
| `kind` | Artifact category |
| `mime_type` | MIME type |
| `size_bytes` | File size |

---

#### `HerbariumSheets`

**Location:** `herbarium_digitisation/app/Models/HerbariumSheets.php`  
**Table:** `herbarium_sheets`

A physical specimen record.

| Field | Purpose |
|-------|---------|
| `family_name` | Plant family |
| `scientific_name` | Species name |
| `collector_name` | Who collected it |
| `locality` | Where collected |
| `country` | Country of collection |
| `habitat` | Environmental context |
| `sheet_image_path` | Image of the sheet |
| `plant_id` | FK → `plant_species` |
| `institution_id` | FK → `institutions` |

---

#### `PlantSpecies`

**Table:** `plant_species`  
Reference lookup table mapping `plant_id` to `scientific_name` and `sample_image_path`.

---

#### `Inferences`

**Table:** `inferences`  
Stores AI plant identification results per user: `predicted_label`, `confidence_score`, `inference_image_path`, `user_id`.

---

#### `PlantMeasurement`

**Table:** `plant_measurements`  
Extracted leaf/plant measurements from Herbascan, linked to an `ExtractJob`.

---

### 4.4 Services

#### `DigitisationJobStateService`

**Location:** `herbarium_digitisation/app/Services/DigitisationJobStateService.php`

Enforces valid state transitions for `ExtractJob`. Prevents invalid state jumps (e.g., `pending → completed`).

**Allowed transitions:**

```
pending  → accepted | failed
accepted → running  | failed
running  → completed | failed
```

**Key methods:**
- `normalizeStatus(string)` — Maps external microservice status strings to internal ones (`cancel_requested` → `failed`)
- `transition(ExtractJob, status, meta)` — Validates, applies, and saves a state change; fires `DigitisationJobStatusUpdated`
- `applyTimestamps(ExtractJob, status)` — Stamps `accepted_at`, `started_at`, `completed_at`, or `failed_at` once only

---

#### `OcrPipelineService`

**Location:** `herbarium_digitisation/app/Services/OcrPipelineService.php`

HTTP client for the OCR pipeline microservice (port 8002).

**Key method:** `submitStoredImages(jobId, images[], callbackBaseUrl)`  
Sends images as multipart form data. The OCR service processes them asynchronously and posts results back via callback.

**Config reads:** `services.ocr_pipeline.url`, `callback_base_url`, `callback_token`

---

#### `ImageQualityCheckService`

**Location:** `herbarium_digitisation/app/Services/ImageQualityCheckService.php`

HTTP client for the IQC microservice (port 9001).

**Key method:** `submitStoredImages(externalJobId, images[])`  
Posts images for quality assessment. Results arrive via callback.

**Config reads:** `services.image_quality_check.url`

---

#### `HerbascanService`

**Location:** `herbarium_digitisation/app/Services/HerbascanService.php`

HTTP client for the Herbascan service (port 9000, separate repo). Orchestrates leaf scanning and measurement extraction.

---

#### `UploadStorageService`

**Location:** `herbarium_digitisation/app/Services/UploadStorageService.php`

Manages file storage for uploaded images. Uses the local filesystem disk. Converts stored paths to absolute paths for microservice submission.

**Config reads:** `FILESYSTEM_DISK`, `DIGITISATION_UPLOADS_DIR`

---

#### `ResultProcessingService`

**Location:** `herbarium_digitisation/app/Services/ResultProcessingService.php`

Imports structured OCR/NER results into the database after a job completes. Calls `saveMeasurementsFromJson()` to persist `PlantMeasurement` records.

---

#### `DigitisationOutputArtifactService`

**Location:** `herbarium_digitisation/app/Services/DigitisationOutputArtifactService.php`

Scans output directories for files produced by the pipeline and creates `ExtractJobArtifact` database records for each.

---

### 4.5 Queue Jobs

#### `DispatchImageQualityCheckJob`

**Location:** `herbarium_digitisation/app/Jobs/DispatchImageQualityCheckJob.php`  
**Queue:** `iqc`  
**Retries:** 3, backoff 30 seconds

Runs in the background after a user uploads images. Fetches the `ExtractJob` with its images, calls `ImageQualityCheckService::submitStoredImages()`.

On failure after all retries: marks the `ExtractJob` as `failed` with an error message.

---

### 4.6 Events

#### `DigitisationJobStatusUpdated`

**Location:** `herbarium_digitisation/app/Events/DigitisationJobStatusUpdated.php`

Broadcast on: `PrivateChannel("digitisation.user.{user_id}")`

**Payload:**

| Field | Purpose |
|-------|---------|
| `job_id` | Which job changed |
| `status` | New status |
| `progress_step` | Current pipeline step |
| `error_message` | Error detail if failed |
| `result_files` | Available output files |
| `completed_at` | Completion timestamp |
| `failed_at` | Failure timestamp |

---

### 4.7 Middleware

| Class | Purpose |
|-------|---------|
| `VerifyCallbackToken` | Validates bearer token for Herbascan callbacks |
| `VerifyIqcCallbackToken` | Validates bearer token for IQC callbacks |
| `VerifyOcrCallbackToken` | Validates bearer token for OCR callbacks |
| `HandleAppearance` | Applies dark/light theme preference |
| `HandleInertiaRequests` | Injects shared Inertia page props (auth user, flash messages) |

---

### 4.8 Frontend Pages

All pages live in `herbarium_digitisation/resources/js/pages/`.

| Page | File | Purpose |
|------|------|---------|
| Dashboard | `user/dashboard.tsx` | Welcome screen with scrollable specimen gallery carousel |
| Digitisation Upload | `user/digitalisation.tsx` | Drag-and-drop upload zone with IQC workflow stepper |
| Digitisation (alt) | `user/digitalisation1.tsx` | Alternative upload/digitisation flow |
| Job Monitor | `user/job.tsx` | Job status cards, progress bars, 4-second polling + WebSocket |
| History | `user/history.tsx` | Past digitisation jobs |
| Plant Identification | `user/identification.tsx` | AI plant ID with heatmap visualisation |
| Map | `user/map.tsx` | Leaflet map showing specimen collection localities |
| Plant Detail | `user/plantdetail.tsx` | Species information page |
| User Profile | `user/profile.tsx` | User account settings |
| Login | `auth/login.tsx` | Email/password login |
| Register | `auth/register.tsx` | New account registration |
| 2FA Challenge | `auth/two-factor-challenge.tsx` | TOTP code entry |

---

### 4.9 AI Identification Service (`ai_service_identification/`)

**Port:** 8001  
**Framework:** FastAPI + PyTorch  
**Model:** OpenCLIP (zero-shot classification)

#### Endpoints

| Method | Path | Input | Output |
|--------|------|-------|--------|
| POST | `/predict` | Image file (multipart) | `[{"species": str, "confidence": float, "Frequency_Bin": str, "category": str, "class_index": int}]` |
| POST | `/heatmap` | Image file (multipart) | `{"heatmap": base64_string}` |

#### How It Works

1. `model_loader.py` loads the CLIP model, image preprocessor, and pre-computed text embeddings for every known species ("a photo of {species_name}")
2. `inference.py::topk_species_predictions()` encodes the input image, computes cosine similarity against all species embeddings, returns top-k matches
3. `inference.py::generate_attention_heatmap()` runs Grad-CAM++ to visualise which image regions influenced the prediction

**Key dependencies:** `torch`, `open_clip_torch`, `opencv-python`, `pytorch_grad_cam`

---

### 4.10 OCR Pipeline (`digitisation_pipeline/`)

**Port:** 8002  
**Framework:** FastAPI + GLM-OCR (GPU required)

#### Endpoint

| Method | Path | Input | Output |
|--------|------|-------|--------|
| POST | `/api/v1/jobs/upload` | `job_id`, images (multipart), `image_manifest`, `callback_base_url` | `{"status": "accepted", "queued_images": N}` |

#### Pipeline

```
+-------------+     +----------------------+     +----------------------+     +-------------------------+     +-------------+
| Input Image |---->| YOLO text regions    |---->| GLM-OCR              |---->| Classifier (multistage) |---->| Result JSON |
|             |     | (concat crops)       |     | local weights, GPU   |     | Pass 1 + Pass 2 (LLM)   |     |             |
+-------------+     +----------------------+     +----------------------+     +-------------------------+     +-------------+
```

1. **Region detection + OCR** (`glm_pipeline.py`) — YOLO finds text regions, crops are stacked flush into one image, GLM-OCR reads it (weights in `models/glm-ocr`, optional LoRA adapter via `GLM_ADAPTER_PATH`)
2. **Pass 1** (`stages/pass1_*`) — regex candidates and taxonomy cross-check
3. **Pass 2** (`stages/pass2_llm.py`) — RAG-guided LLM extraction/verification via Ollama (`LLM_MODEL`, e.g. `qwen2.5:7b-instruct` — a text LLM, unrelated to the removed Qwen VLM OCR engine)

NER, Tesseract and the Qwen VLM engine were removed; GLM-OCR is the only engine and Laravel no longer sends `ocr_engine` / `fallback_policy`. GLM inference is serialised with a lock because background tasks share one GPU model.

**Output format:**
```json
{
  "ocr_text": "raw extracted text",
  "ner_output": { "entities": { ... } },
  "llm_verified": { "species": "...", "location": "...", ... }
}
```

**Setup:** Place the GLM-OCR weights in `models/glm-ocr` (no downloader provided). Run `python cuda_check.py` to verify GPU. Start from `digitisation_pipeline/app` (flat imports).

---

### 4.11 Image Quality Check (`image_quality_check/`)

**Port:** 9001  
**Framework:** FastAPI

#### Endpoints

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/health` | Liveness check |
| POST | `/api/v1/jobs/upload` | Submit images for quality assessment |

#### Quality Checks (in order)

| Check | Method | Threshold |
|-------|--------|-----------|
| EXIF rotation correction | EXIF tag 274 | Auto-applied |
| Dimension — hard minimum | Width × Height | 1000 × 700 px |
| Dimension — soft minimum | Width × Height | 1800 × 1200 px (warning, not reject) |
| Blur detection | Laplacian variance | < 120 = too blurry |
| Perceptual quality | BRISQUE score | > 40 = poor quality |
| File size | Bytes | > 50 MB = rejected |

Images passing all hard checks are marked `accepted`. The callback to Laravel includes per-image results so the user can review what was rejected and why.

**Callback behaviour:** Retries 3 times with 1.5-second delay on failure, 30-second timeout per attempt.

---

## 5. Setup & Installation

### Required Tools

| Tool | Version | Purpose |
|------|---------|---------|
| PHP | 8.2+ | Laravel backend |
| Composer | 2.x | PHP package manager |
| Node.js | 18+ (LTS) | Frontend build |
| npm | 9+ | JS package manager |
| MySQL | 8.0+ | Database (via XAMPP) |
| Python | 3.11 | All microservices |
| XAMPP | Any | MySQL + Apache (MySQL only needed) |
| Git | Any | Version control |

**Optional (for full pipeline):**
- CUDA-capable GPU — required for GLM-OCR and Herbascan
- `cuda_check.py` verifies GPU availability

### Environment Variables

Copy `herbarium_digitisation/.env.example` to `herbarium_digitisation/.env` and fill in:

| Variable | Default | Required |
|----------|---------|----------|
| `APP_KEY` | (generated) | Yes — run `php artisan key:generate` |
| `DB_HOST` | `127.0.0.1` | Yes |
| `DB_DATABASE` | — | Yes — create this database in MySQL |
| `DB_USERNAME` | — | Yes |
| `DB_PASSWORD` | — | Yes |
| `HERBASCAN_SERVICE_URL` | `http://127.0.0.1:9000` | If using Herbascan |
| `IQC_SERVICE_URL` | `http://127.0.0.1:9001` | Yes |
| `OCR_PIPELINE_URL` | `http://127.0.0.1:8002` | Yes |
| `IDENTIFICATION_API_URL` | `http://127.0.0.1:8001` | Yes |
| `BROADCAST_CONNECTION` | `log` (dev) | Set to `reverb` for real-time updates |

### Installation Steps

#### 1. Main App

```powershell
cd herbarium_digitisation
composer install
npm install
cp .env.example .env
# Edit .env — set DB_DATABASE, DB_USERNAME, DB_PASSWORD
php artisan key:generate
php artisan migrate
php artisan db:seed
php artisan storage:link
```

#### 2. AI Identification Service

```powershell
cd ai_service_identification
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
```

#### 3. OCR Pipeline

```powershell
cd digitisation_pipeline
python -m venv .ocr-venv
.\.ocr-venv\Scripts\activate
pip install -r requirements.txt
python cuda_check.py  # Verify GPU for GLM-OCR (weights go in models/glm-ocr)
```

#### 4. Image Quality Check

```powershell
cd image_quality_check
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
```

#### 5. Herbascan (separate repo)

Clone Herbascan alongside this repo and follow its own setup instructions. It should run on port 9000.

---

## 6. Running the Project

### Quick Start (Recommended)

```powershell
# From repo root
powershell -ExecutionPolicy Bypass -File .\start-dev.ps1
```

This starts: Laravel (8000), React/Vite (5173), AI Identification (8001), IQC (9001), and the queue worker.

**Note:** OCR pipeline (8002) and Herbascan (9000) are commented out in `start-dev.ps1`. Start them manually if needed.

### Manual Start (Per Service)

**Laravel backend:**
```powershell
cd herbarium_digitisation
php artisan serve --host 0.0.0.0 --port 8000
```

**React frontend (Vite dev server):**
```powershell
cd herbarium_digitisation
npm run dev
```

**Queue worker (required for IQC):**
```powershell
cd herbarium_digitisation
php artisan queue:work --queue=iqc,default
```

**Laravel Reverb (WebSocket, for real-time updates):**
```powershell
cd herbarium_digitisation
php artisan reverb:start
```

**AI Identification:**
```powershell
cd ai_service_identification
.\.venv\Scripts\activate
python -m uvicorn app.main:app --host 0.0.0.0 --reload --port 8001
```

> **Always include `--host 0.0.0.0`.** Without it, uvicorn binds to `127.0.0.1` only, and Laravel — which reaches this service via the LAN IP configured in `.env`'s `IDENTIFICATION_API_URL` — fails to connect (connection refused/timeout) even though the service looks like it's running fine.

**IQC:**
```powershell
cd image_quality_check
.\.venv\Scripts\Activate.ps1
uvicorn app.main:app --host 0.0.0.0 --port 9001 --reload
```

**OCR Pipeline (GLM-OCR — GPU required):**
```powershell
cd digitisation_pipeline\app
..\.ocr-venv\Scripts\Activate.ps1
python -m uvicorn app:app --reload --host 0.0.0.0 --port 8002
```

### LAN / Hotspot Access

When running on a LAN or mobile hotspot so other devices can access the app:

1. Find your machine's IP (e.g., `192.168.1.10`)
2. Edit `herbarium_digitisation/vite.config.ts`:
   ```ts
   server: {
     origin: 'http://192.168.1.10:5173',
     hmr: { host: '192.168.1.10' }
   }
   ```
3. If network connection type causes issues:
   ```powershell
   Set-NetConnectionProfile -NetworkCategory Private
   ```

---

## 7. Testing

### PHP / Laravel

```powershell
# From herbarium_digitisation/
php artisan test
```

Uses PestPHP (v3.8) as the test runner. Test files live in `tests/`.

**Code style check (no fix):**
```powershell
./vendor/bin/pint --test
```

**Code style fix:**
```powershell
./vendor/bin/pint
```

### Frontend

```powershell
# From herbarium_digitisation/
npm run lint:check      # ESLint — reports errors without fixing
npm run format:check    # Prettier — reports formatting issues
npm run types:check     # TypeScript — checks types without compiling
```

**Auto-fix:**
```powershell
npm run lint            # ESLint with auto-fix
npm run format          # Prettier with auto-fix
```

### Python Microservices

No automated test suite was found in the repository at time of writing. Manual testing is done by starting each service and sending HTTP requests (e.g., with `curl` or Postman).

### CI

GitHub Actions workflows are not present on all branches. Always run the local checks above before merging.

---

## 8. Deployment

> **Note:** This project is primarily a university/research prototype running locally. Production deployment guidance is limited in the repository. The notes below are based on the available configuration.

### Production Checklist

- Set `APP_ENV=production` and `APP_DEBUG=false` in `.env`
- Set `BROADCAST_CONNECTION=reverb` for real-time updates
- Build the frontend: `npm run build` (from `herbarium_digitisation/`)
- Run database migrations: `php artisan migrate --force`
- Set up a process manager (e.g., Supervisor) to keep the queue worker and Reverb running
- Configure a web server (Nginx or Apache) to proxy to Laravel on port 8000
- Run each Python microservice under a process manager or systemd service

### Database Reset (Dev Only)

```powershell
# From herbarium_digitisation/ — destroys all data
php artisan migrate:fresh --seed
```

### Cache Management

```powershell
php artisan optimize:clear    # Clears config, route, view caches
```

---

## 9. Developer Guide

### Adding a New Page (Frontend)

1. Create a new `.tsx` file in `herbarium_digitisation/resources/js/pages/user/`
2. Add a corresponding route in `routes/web.php`:
   ```php
   Route::get('/mypage', fn() => Inertia::render('user/mypage'))->middleware('auth');
   ```
3. The page will automatically appear in Wayfinder route helpers after `npm run dev`
4. Use existing layout components: wrap content in `<AppShell>` with `<AppHeader>` and `<AppSidebar>`

### Adding a New API Endpoint

1. Add the route in `routes/web.php` (or `api.php` for microservice callbacks)
2. Create or extend a controller in `app/Http/Controllers/`
3. If the endpoint modifies `ExtractJob` status, always go through `DigitisationJobStateService::transition()` — never set `status` directly
4. Fire `DigitisationJobStatusUpdated` after any status change so the frontend updates in real-time

### Adding a New Database Table

1. Create a migration: `php artisan make:migration create_mytable_table`
2. Define columns in the `up()` method
3. Create a model: `php artisan make:model MyModel`
4. Run: `php artisan migrate`

### Modifying the State Machine

`DigitisationJobStateService::ALLOWED_TRANSITIONS` defines valid moves. Add new states or transitions there. Update `applyTimestamps()` to stamp any new timestamps.

### Coding Conventions

**PHP (Laravel):**
- PSR-12 style, enforced by Laravel Pint (`./vendor/bin/pint`)
- Controllers stay thin — business logic goes in Services
- Use typed properties and return types

**TypeScript/React:**
- ESLint + Prettier enforced (run `npm run lint` + `npm run format`)
- React Compiler is active — avoid patterns that defeat memoisation (inline objects/arrays in props)
- Wayfinder route helpers live in `resources/js/actions/` — never edit these files manually, they are regenerated on `npm run dev`
- UI primitives come from `components/ui/` (Radix UI + Tailwind) — add new primitives there, not inline

**Python (microservices):**
- No enforced linter found — follow PEP 8 conventions
- FastAPI dependency injection pattern used throughout

### Common Debugging Tips

| Problem | Likely Cause | Fix |
|---------|-------------|-----|
| IQC job never starts | Queue worker not running | `php artisan queue:work --queue=iqc,default` |
| IQC job stuck pending | `.venv` not activated, wrong path | Use `.venv` not `.ocr-venv` for IQC service |
| WebSocket not updating | Reverb not running | `php artisan reverb:start` |
| Vite HMR broken on LAN | `hmr.host` not set | Update `vite.config.ts` with server IP |
| OCR callback fails | Bearer token mismatch | Check `INTERNAL_CALLBACK_TOKEN` in `.env` |
| GLM-OCR fails to start | No GPU / missing weights / wrong index | Run `python cuda_check.py`; check `models/glm-ocr` exists; set `GLM_GPU_INDEX` |
| CSS changes not showing | Tailwind v4 purge | Restart `npm run dev` |
| Route not found | Wayfinder not regenerated | Restart `npm run dev` |
| 419 CSRF error | Session expired | Refresh page; check `SESSION_DOMAIN` in `.env` |

---

## 10. Glossary

| Term | Definition |
|------|-----------|
| **Herbarium sheet** | A physical plant specimen dried and mounted on archival card with a label containing collection data |
| **Digitisation** | Converting physical specimen data (image + label text) into structured digital records |
| **IQC** | Image Quality Check — automated assessment of whether an uploaded photo meets minimum standards for processing |
| **OCR** | Optical Character Recognition — software that converts text in images to machine-readable text |
| **NER** | Named Entity Recognition — AI model that identifies specific types of information (species names, localities) within extracted text |
| **LLM** | Large Language Model — used here to verify and correct NER output |
| **Herbascan** | External tool (fork of LeafMachine2) that extracts physical measurements (leaf size, shape) from herbarium sheet images |
| **CLIP** | Contrastive Language-Image Pre-training — OpenAI model used for zero-shot plant species identification |
| **Grad-CAM++** | Gradient-weighted Class Activation Mapping — visualisation showing which image regions influenced a classification |
| **BRISQUE** | Blind/Referenceless Image Spatial Quality Evaluator — perceptual image quality metric (lower = better) |
| **Laplacian variance** | Measure of image sharpness; low value = blurry image |
| **Inertia.js** | Library connecting Laravel and React without a separate REST API — server renders the first page, React handles subsequent navigation |
| **Wayfinder** | Laravel package that generates type-safe TypeScript route helpers from PHP route definitions |
| **Reverb** | Laravel's first-party WebSocket server used for real-time broadcast events |
| **Laravel Echo** | JavaScript library that listens to Laravel broadcast events on the frontend |
| **Fortify** | Laravel authentication scaffolding (login, registration, 2FA, password reset) |
| **Queue worker** | Background process that pulls jobs from the database queue and executes them |
| **Callback route** | An HTTP endpoint that microservices POST results to after async processing completes |
| **ExtractJob** | Database record tracking a digitisation session from upload through to completed results |
| **Darwin Core / GBIF** | International biodiversity data standards used to train the NER model |

---

## 11. Maintenance Notes

### Known Risks

| Risk | Severity | Detail |
|------|----------|--------|
| Microservice crashes are silent | High | If IQC, OCR, or AI service goes down, users see jobs stuck in `pending`. No health dashboard exists. |
| Queue worker death | High | If the queue worker process dies, all IQC jobs queue silently forever. Needs process supervision. |
| Callback token rotation | Medium | Bearer tokens for microservice callbacks are static in `.env`. Rotating them requires updating `.env` on both Laravel and each microservice. |
| Herbascan tight coupling | Medium | Herbascan is a separate repo with no formal contract. Updates to it can break callbacks without warning. |
| GPU-only GLM path | Medium | The OCR service (port 8002) needs a GPU and local GLM weights; there is no CPU/Tesseract fallback, so OCR jobs fail on machines without them. |

### Technical Debt

- `DigitisationJob` and `ExtractJob` appear to be two overlapping models for similar concepts. Understand which is canonical before modifying either.
- `digitalisation.tsx` and `digitalisation1.tsx` are two pages for related flows — their exact differences are not documented.
- Python microservices have no automated test coverage.
- The IQC venv is named `.venv` but `start-dev.ps1` and the manual instructions previously used inconsistent names — verify before onboarding new developers.

### Safe to Edit

- `resources/js/pages/` — adding or modifying pages
- `resources/js/components/` — adding or modifying components (not `ui/` primitives lightly)
- `app/Http/Controllers/` — adding actions to existing controllers
- `app/Services/` — adding new service classes
- `database/migrations/` — adding new migrations (never edit existing ones)
- `routes/web.php`, `routes/settings.php` — adding routes
- `.env` — environment-specific configuration

### Change Carefully

| File/Area | Why |
|-----------|-----|
| `resources/js/actions/` | Auto-generated by Wayfinder — changes are overwritten on next `npm run dev` |
| `DigitisationJobStateService.php` | State machine — wrong transitions corrupt job records |
| `routes/api.php` | Callback routes — breaking these stops microservices from reporting results |
| Middleware (`VerifyCallbackToken`, etc.) | Weakening token validation is a security issue |
| `database/migrations/` (existing) | Never modify applied migrations — create new ones instead |
| `ExtractJob` model | Many services depend on its field names; rename with care |

### Suggested Improvements

1. **Process supervision** — Use Supervisor or systemd to keep queue worker and Reverb alive
2. **Health dashboard** — Add a `/admin/health` page checking all microservice ports
3. **Automated tests for microservices** — Add pytest suites for IQC quality checks and OCR pipeline
4. **Consolidate DigitisationJob / ExtractJob** — Determine which model is authoritative and remove the other
5. **Structured logging** — Pipe microservice logs to a central location (e.g., file, Sentry)
6. **API versioning** — Internal callback routes have no version prefix; add `/v1/` before the API grows

---

## 12. Quick Start

Get the project running in under 10 minutes on a machine with PHP, Node, Python, and XAMPP installed.

```powershell
# 1. Start MySQL via XAMPP Control Panel, create a database called 'herbarium'

# 2. Set up the main app
cd herbarium_digitisation
composer install
npm install
cp .env.example .env
# Edit .env: set DB_DATABASE=herbarium, DB_USERNAME=root, DB_PASSWORD=
php artisan key:generate
php artisan migrate --seed
php artisan storage:link

# 3. Set up Python services (once each)
cd ../ai_service_identification
python -m venv .venv && .\.venv\Scripts\activate && pip install -r requirements.txt

cd ../image_quality_check
python -m venv .venv && .\.venv\Scripts\activate && pip install -r requirements.txt

# 4. Launch everything
cd ..
powershell -ExecutionPolicy Bypass -File .\start-dev.ps1

# 5. Open browser
# Main app:  http://localhost:8000
# Vite HMR:  http://localhost:5173
```

Register an account, upload some herbarium sheet images, and follow the digitisation workflow stepper.

For OCR to work, also start the OCR pipeline manually:

```powershell
cd digitisation_pipeline
.\.ocr-venv\Scripts\Activate.ps1
python -m uvicorn app.app:app --reload --host 0.0.0.0 --port 8002
```
