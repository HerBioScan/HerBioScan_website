# Herbarium Digitisation Platform — Master Setup Guide

Herbarium specimen digitisation monorepo. One Laravel/React main app plus four independent microservices.

| Directory | Stack | Port |
|---|---|---|
| `herbarium_digitisation/` | Laravel 12 + React 19 (Inertia) — main app | 8000 |
| `ai_service_identification/` | Python 3.11 / FastAPI — plant ID | 8001 |
| `digitisation_pipeline/` | Python 3.11 / FastAPI — OCR + NER + LLM | 8002 / 8003 |
| `image_quality_check/` | Python 3.11 / FastAPI — image quality check (IQC) | 9001 |
| `sdm_pipeline/` | R — species distribution model pipeline (offline, standalone) | — |
| Herbascan (separate repo, fork of LeafMachine2) | Python | 9000 |

SeaweedFS (S3-compatible object storage) serves ports **8333** (S3 API) / **8888** (filer UI).

---

## 1. Prerequisites

- PHP 8.4+, Composer
- Node.js 20+, npm
- PostgreSQL (local install **or** Docker) — see [§3](#3-database-postgresql)
- SeaweedFS — see [§4](#4-seaweedfs-object-storage)
- Python 3.11 + `venv` (for each microservice)
- Docker Desktop — only if using the Docker Postgres option
- R + RTools — only if regenerating SDM pipeline outputs from scratch (see [§10](#10-sdm-pipeline-regenerating-outputs-from-scratch))

---

## 2. Main App — Install & Configure

```bash
cd herbarium_digitisation
composer install
npm install
cp .env.example .env
php artisan key:generate
```

---

## 3. Database (PostgreSQL)

### Option A — Local PostgreSQL

1. Install from [postgresql.org/download/windows](https://www.postgresql.org/download/windows/). During setup: set a password for the `postgres` superuser, keep default port `5432`, install **pgAdmin 4** when offered. Runs as a Windows service — starts automatically.
2. In pgAdmin 4: **Servers** → connect → right-click **Databases** → **Create > Database**, name it `herbarium_db`.
3. Enable PHP Postgres extensions — open `php.ini` (e.g. `C:\xampp\php\php.ini`), remove the leading `;` from:
   ```ini
   extension=pdo_pgsql
   extension=pgsql
   ```
   Close/reopen your terminal after saving. Verify: `php -m | grep pgsql` — both `pgsql` and `pdo_pgsql` should appear.
4. `herbarium_digitisation/.env`:
   ```
   DB_CONNECTION=pgsql
   DB_HOST=127.0.0.1
   DB_PORT=5432
   DB_DATABASE=herbarium_db
   DB_USERNAME=postgres
   DB_PASSWORD=your_postgres_install_password
   ```
5. `php artisan migrate:fresh --seed`

### Option B — Docker Postgres

Use if you don't want Postgres installed locally, or port 5432 is taken.

```bash
cd docker/postgres
docker-compose up -d      # runs on host port 5433 (avoids clashing with a local install)
```

Same PHP extension step as Option A step 3. Then `.env`:
```
DB_CONNECTION=pgsql
DB_HOST=127.0.0.1
DB_PORT=5433
DB_DATABASE=herbarium_db
DB_USERNAME=postgres
DB_PASSWORD=secret
```

```bash
php artisan migrate:fresh --seed
```

Stop the container: `docker-compose down` (from `docker/postgres`).

### After pulling new commits

```bash
php artisan migrate
```

Migration conventions:
- Migrations run in file order (earliest timestamp → latest). Reorder by changing a file's timestamp.
- A table with a foreign key must have the referenced table's migration run first.
- New migration: `php artisan make:migration create_<table_name>_table`.

---

## 4. SeaweedFS (Object Storage)

All media (herbarium sheet images, thumbnails, uploads, heatmaps, profile photos) lives in SeaweedFS, an S3-compatible store served via short-lived signed URLs — never directly exposed like `public/storage/` would be.

1. **Download** the Windows binary from the [SeaweedFS releases page](https://github.com/seaweedfs/seaweedfs/releases). Extract `weed.exe` to `C:\seaweedfs\`.
2. **Create** `C:\seaweedfs\s3.json`:
   ```json
   {
       "identities": [
           {
               "name": "herbarium",
               "credentials": [
                   { "accessKey": "herbarium_access", "secretKey": "herbarium_secret_key_change_this" }
               ],
               "actions": ["Admin", "Read", "Write"]
           }
       ]
   }
   ```
3. **Start it** (leave running; filer UI at `http://localhost:8888`):
   ```powershell
   C:\seaweedfs\weed.exe server -filer -s3 -s3.config=C:\seaweedfs\s3.json -dir=C:\seaweedfs\data -volume.port=8081 -master.port=9333 -filer.port=8888 -s3.port=8333
   ```
   > Ports 9000/9001 are reserved for Herbascan/IQC — SeaweedFS uses 8333 (S3 API) and 8888 (filer UI).
4. **Install the Laravel S3 package**:
   ```bash
   composer require league/flysystem-aws-s3-v3
   ```
5. **Add to `.env`**:
   ```
   AWS_ACCESS_KEY_ID=herbarium_access
   AWS_SECRET_ACCESS_KEY=herbarium_secret_key_change_this
   AWS_DEFAULT_REGION=us-east-1
   AWS_BUCKET=herbarium
   AWS_ENDPOINT=http://localhost:8333
   AWS_USE_PATH_STYLE_ENDPOINT=true
   DIGITISATION_OUTPUTS_DISK=s3
   ```
6. **Create the bucket**, then migrate any existing local files in:
   ```bash
   php artisan tinker
   ```
   ```php
   Storage::disk('s3')->getClient()->createBucket(['Bucket' => 'herbarium']);
   exit
   ```
   ```bash
   php artisan storage:migrate-to-s3 --dry-run   # preview first
   php artisan storage:migrate-to-s3              # then run for real
   ```

---

## 5. Herbarium Sheet Images

The homepage gallery and plant detail pages need real specimen images — **not committed to the repo**, set up manually.

1. **Get the originals** from a teammate (`herbarium-sheets/originals/` folder) and **`image_mapping.csv`** — place at:
   ```
   herbarium_digitisation/storage/app/public/herbarium-sheets/originals/
   herbarium_digitisation/app/Console/util/image_mapping.csv
   ```
2. `php artisan storage:link` (once per machine).
3. In `php.ini`, uncomment (remove `;` from) the `gd` extension line — installed but disabled by default.
4. Generate thumbnails, then link records to the database (re-run link step after every `migrate:fresh --seed`):
   ```bash
   php artisan herbarium:generate-thumbnails
   php artisan herbarium:link-local-images
   ```
   Expect `Linked: 22, No local file found: 178` if all originals are present.
5. **Push to SeaweedFS**: run `php artisan storage:migrate-to-s3` (see §4 step 6) to move the linked files off local disk. New originals added later under SeaweedFS's `herbarium-sheets/originals/` path can be re-thumbnailed with:
   ```bash
   php artisan herbarium:generate-thumbnails --force   # overwrite existing
   ```

> Without images, the app still works — the homepage gallery and recent-species grid just show no cards.

---

## 6. Run the Main App

```bash
npm run build
php artisan serve
```
Visit `http://localhost:8000`.

For active frontend development, run these in separate terminals instead of `npm run build`:
```powershell
php artisan serve --host 0.0.0.0 --port 8000    # backend
npm run dev                                       # Vite + React, hot reload
php artisan queue:work --queue=iqc,default        # required for IQC jobs
php artisan reverb:start                          # WebSocket server, port 8080 — real-time job status
```

### All-at-once (after first-time setup)

```powershell
powershell -ExecutionPolicy Bypass -File .\start-dev.ps1
```
OCR pipeline and Herbascan are commented out in that script — start manually when needed.

### Debug
```bash
php artisan optimize:clear   # clear all caches
```

---

## 7. Microservices

### 7.1 AI Identification (port 8001)

> Get `class_statistics_without_test.csv` from a teammate → `herbarium_digitisation/storage/app/public/identification_pipeline/` (otherwise `identification.tsx` won't render).
> Get `best_bioclip_last_trans.pt`, `class_text_features.pt`, `stageA_valid_final_best.pth` from a teammate → `ai_service_identification/models/` (create the folder if missing).

```powershell
cd ai_service_identification
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python -m uvicorn app.main:app --reload --port 8001
```

Needs its own queue worker + migrations:
```bash
cd herbarium_digitisation
php artisan migrate
php artisan queue:work identification_database --queue=identification
```

### 7.2 Image Quality Check / IQC (port 9001)

```powershell
cd image_quality_check
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 9001 --reload
```
Requires the `queue:work --queue=iqc,default` worker from §6 running.

### 7.3 OCR Pipeline (port 8002 / 8003)

Runs OCR → NER → LLM verification, async callbacks to Laravel. Request fields: `ocr_engine` (`tesseract` default, or `qwen`), `fallback_policy` (`per_image` default, or `none`).

```powershell
cd digitisation_pipeline
python -m venv .ocr-venv
.\.ocr-venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
cd app
python hf_setup.py       # downloads Qwen model locally
python cuda_check.py     # verify GPU — do not run Qwen without one
python -m uvicorn app:app --reload --host 0.0.0.0 --port 8002
```
Qwen engine (GPU required): `python -m uvicorn qwen_app:app --reload --host 0.0.0.0 --port 8003`

LLM cross-checking needs Ollama running:
```bash
ollama pull llama3:8b
```

**DO NOT run `qwen_app` without a GPU** — unoptimized and will freeze the machine.

### 7.4 Leaf Measurement / Herbascan (port 9000, separate repo)

```powershell
git clone https://github.com/DamianCWQ/HerbaScan.git
cd HerbaScan

python -m venv .venv
.venv\Scripts\Activate.ps1

python -m pip install --upgrade pip setuptools wheel
python -m pip install uv        # or skip and use plain `pip install` below

uv pip install -r requirements.txt
uv pip install "git+https://github.com/waspinator/pycococreator.git@fba8f4098f3c7aaa05fe119dc93bbe4063afdab8#egg=pycococreatortools"
uv pip install "pycocotools>=2.0.5"
uv pip install "opencv-contrib-python-headless==4.7.0.72"
uv pip install "vit-pytorch==0.37.1"
uv pip install torch==2.3.1 torchvision==0.18.1 torchaudio==2.3.1 --index-url https://download.pytorch.org/whl/cu121

uvicorn api.main:app --reload --port 9000
```

---

## 8. Security — Microservice Callback Tokens

Internal callback routes (`/api/internal/iqc/jobs`, `/api/internal/ocr/jobs`, `/api/internal/herbascan/jobs`) require a shared-secret bearer token per microservice, or Laravel returns 401 (500 if the env var is missing/empty — treated as misconfigured, never silently accepted).

1. **Generate** (run once, keep the output):
   ```powershell
   php artisan tinker --execute="echo implode(PHP_EOL, ['HERBASCAN_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'IQC_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'OCR_CALLBACK_TOKEN='.bin2hex(random_bytes(32))]);"
   ```
2. **`herbarium_digitisation/.env`**:
   ```
   HERBASCAN_CALLBACK_TOKEN=<generated>
   IQC_CALLBACK_TOKEN=<generated>
   OCR_CALLBACK_TOKEN=<generated>
   ```
3. **`image_quality_check/.env`**: `IQC_CALLBACK_TOKEN=<same value>`
4. **`digitisation_pipeline/.env`**: `OCR_CALLBACK_TOKEN=<same value>`
5. **Herbascan `.env`**: `HERBASCAN_CALLBACK_TOKEN=<same value>`

---

## 9. Species Distribution Models (SDM)

The `/species-distribution` page, specimen-detail map inset, and `/map` range-overlay toggle display suitability rasters produced offline by `sdm_pipeline/` (a separate R pipeline — never talks to Laravel directly). A Laravel command publishes a finished run's outputs into the app.

`sdm_pipeline/outputs/` (~200MB+) is **not committed** — generated data.

1. **Get the outputs** from a teammate, place as a sibling of `herbarium_digitisation/`:
   ```
   COS40005_Computing_Technology_Project_A/
   ├── herbarium_digitisation/
   └── sdm_pipeline/
       └── outputs/
           ├── Dipterocarpus_caudiferus/
           ├── ...
           └── summary_metrics_all_species.csv
   ```
   Different location? Set `SDM_PIPELINE_OUTPUT_PATH` in `herbarium_digitisation/.env`.
2. **Check `.env`** (already templated in `.env.example`):
   ```
   SDM_PIPELINE_OUTPUT_PATH=../sdm_pipeline/outputs
   SDM_OUTPUTS_DISK=local
   SDM_OUTPUTS_PREFIX=sdm
   ```
3. **Seed the database** (skip if already run after placing outputs): `php artisan migrate:fresh --seed` — `plant_species` must contain matching species before publishing, or every species comes back unmatched.
4. **Publish**:
   ```bash
   php artisan sdm:publish --dry-run   # preview: all species should be matched
   php artisan sdm:publish             # uploads .tif rasters + writes species_distribution_models rows
   php artisan sdm:publish --force     # re-upload files that already exist (e.g. after a pipeline rerun)
   ```
5. **View**: `/species-distribution` (switch Continuous / Binary TSS / Binary ROC / Uncertainty), the map inset on a specimen detail page, and the overlay toggle on `/map`.

### 10. SDM Pipeline — regenerating outputs from scratch

A much longer process (occurrence data → environmental predictors → model training → projection). You don't need R installed just to publish an existing `outputs/` folder. Full methodology, verification checklist, and known limitations: [`sdm_pipeline/README.md`](sdm_pipeline/README.md).

Quick start:
```bash
cd sdm_pipeline
Rscript install_packages.R      # or: R -e "renv::restore()" if renv.lock is present
Rscript run_pipeline.R
```
Requires R + RTools:
```powershell
winget install --id RProject.R
winget install --id RProject.Rtools
```
Each stage can also run independently (`Rscript R/01_extract_occurrences.R`, etc.) — useful to redo one stage without repeating an expensive raster download or model fit. Training/projecting all ~65 species parallelizes across species (`config.R`'s `N_WORKERS`); see `sdm_pipeline/README.md` for tuning on a shared/lab machine.

---

## 11. Mobile Phone-Scan Upload

Logged-in users scan a QR code to upload specimen photos from their phone, no app install or phone login. QR encodes a signed `/scan` URL, valid 60 minutes, scoped to the desktop user.

**Requirements:**
1. Logged in on desktop — the "Upload from phone" button (`/digitalisation`) needs an authenticated session to mint the link.
2. Phone on the same Wi-Fi/LAN. Find the machine's LAN IP with `ipconfig`, set `APP_URL` in `.env` to it (not `localhost`) — e.g. `APP_URL=http://192.168.x.x:8000`.
3. Windows Firewall must allow inbound TCP 8000 (and 5173 for Vite if loading the desktop page over LAN too). Elevated PowerShell:
   ```powershell
   New-NetFirewallRule -DisplayName "Laravel Dev Server (8000)" -Direction Inbound -Protocol TCP -LocalPort 8000 -Action Allow -Profile Private
   ```
4. On a mobile hotspot, the Wi-Fi profile may show as `Public`, silently dropping inbound connections even with the firewall rule and `--host 0.0.0.0` correct. Fix (elevated PowerShell):
   ```powershell
   Get-NetConnectionProfile
   Set-NetConnectionProfile -InterfaceAlias 'Wi-Fi 2' -NetworkCategory Private
   ```
   (replace `'Wi-Fi 2'` with your actual `InterfaceAlias`)

**Accepted photos:** `jpg`, `jpeg`, `png`, `tiff`, `tif`, `heic`, `heif`, `webp` — up to 100MB/file, multiple per batch. Originals stored as-is, only a thumbnail is generated separately.

**Troubleshooting:**
- QR/link stopped working → expired after 60 min, re-open the dialog for a fresh one.
- Upload silently does nothing / page reloads blank → check for a red validation-error banner (e.g. unsupported file type).
- Nothing happens on the phone, no error page → almost always firewall (step 3) or `APP_URL` (step 2).

---

## 12. LAN / Hotspot Networking

Update `herbarium_digitisation/vite.config.ts` — `server.origin` and `hmr.host` — to the machine's LAN IP (raw IP, no stray spaces, or LAN asset loading breaks silently).

If Vite HMR fails, set the Windows network profile to Private:
```powershell
Set-NetConnectionProfile -NetworkCategory Private
```

OCR-specific firewall rule if needed:
```powershell
netsh advfirewall firewall add rule name="Allow 8002" dir=in action=allow protocol=TCP localport=8002
```

---

## 13. Viewing the Database

**Database Client** VS Code extension (by Weijan Chen, `cweijan.vscode-database-client2`):

| Setting | Local | Docker |
|---|---|---|
| Host | 127.0.0.1 | 127.0.0.1 |
| Port | 5432 | 5433 |
| Database | herbarium_db | herbarium_db |
| Username | postgres | postgres |
| Password | *(your install password)* | secret |

---

## 14. Data Analytics Setup (Maps)

```bash
npm install leaflet react-leaflet
npm install -D @types/leaflet
```

---

## 15. Testing

Pest PHP, SQLite in-memory — no external services needed. `phpunit.xml` already sets `DB_CONNECTION=sqlite`, `DB_DATABASE=:memory:`. Run from `herbarium_digitisation/`:

```bash
php vendor/bin/pest --no-coverage                                          # all tests
php vendor/bin/pest tests/Unit --no-coverage                               # unit only
php vendor/bin/pest tests/Feature --no-coverage                            # feature only
php vendor/bin/pest tests/Unit/Services/OcrJobStateServiceTest.php --no-coverage  # one file
php vendor/bin/pest --filter "normalizeStatus" --no-coverage               # by name
php vendor/bin/pest --coverage                                             # requires Xdebug or PCOV
```

```
tests/
├── Unit/
│   ├── Actions/          # Fortify CreateNewUser, ResetUserPassword
│   ├── Concerns/         # PasswordValidationRules, ProfileValidationRules traits
│   ├── Controllers/      # Auth, Dashboard, Map, Details, Predict, DigitisationResult,
│   │                     # ImageQualityCheckCallback, OcrJobCallback controllers
│   ├── Jobs/             # DispatchImageQualityCheckJob
│   ├── Middleware/       # VerifyCallbackToken, VerifyIqcCallbackToken
│   ├── Models/           # AssociatedSpecies, DigitisationResult, ExtractJob,
│   │                     # ExtractJobArtifact, User
│   ├── Requests/         # SubmitOCRJobRequest, SubmitDigitisationJobRequest
│   └── Services/         # DigitisationJobStateService, OcrJobStateService,
│                         # ImageQualityCheckStateService, UploadStorageService,
│                         # ResultProcessingService, OcrPipelineService,
│                         # HerbascanService, DigitisationOutputArtifactService,
│                         # ImageQualityCheckService
└── Feature/              # HTTP-level integration tests
```

---

## 16. Notification System — Migration Notes

Identification jobs run async via queue. `2026-06-26` migrations added a per-user notification feed:

- `add_user_id_to_identification_requests_table` — nullable FK `user_id` → `users.user_id` (nullable so unowned/legacy and unauthenticated rows stay valid).
- `create_notifications_table` — standard Laravel database-notifications table, written by `App\Notifications\IdentificationStatusChanged` on `completed`/`failed`/`retrying`.

Related code: `IdentificationRequest::user()` relationship, `ProcessIdentificationJob` fires notifications, `NotificationController` (`GET /api/user/notifications`, `POST /api/user/notifications/mark-read`), `POST /api/identify` moved into `auth` middleware.

**Troubleshooting:**
- `SQLSTATE: Cannot add foreign key` on migrate → confirm `users` table's primary key is named `user_id`, not `id` (non-standard PK name in this project).
- Notifications not appearing → the queue worker must be running:
  ```bash
  php artisan queue:work --connection=identification_database --queue=identification
  ```

---

## Full docs index

- [`sdm_pipeline/README.md`](sdm_pipeline/README.md) — SDM pipeline methodology, verification checklist, known limitations (long-form science reference, not setup steps).
- [`herbarium_digitisation/database/README.md`](herbarium_digitisation/database/README.md) — full migration history detail.
