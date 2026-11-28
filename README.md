# 1. HOW TO RUN

## Initial Setup

1. run `composer install` to download all available dependencies for the backend
2. run `npm install` for all frontend dependencies such as React and other libraries
3. run `cp .env.example .env` to get a copy of the Laravel environment file
   3.1. check and edit configuration for database connection as well as ensure that XAMPP is running the local MySQL server
4. generate an encryption key by running 'php artisan key:generate'

### PHP extensions (`php.ini`)

A fresh XAMPP PHP ships with all extensions disabled. In `C:\xampp\php\php.ini`, remove the leading `;` from `extension=curl`, `fileinfo`, `gd`, `mbstring`, `exif` (after mbstring), `openssl`, `pdo_pgsql`, `pgsql` and `zip`. If you start the app with bare `php artisan serve`, also raise `upload_max_filesize` and `post_max_size` to `500M`, `memory_limit` to `1024M` and `max_execution_time` to `300` (`composer serve` does this for you). Restart your terminal and running PHP processes afterwards. Full details: [README_MASTER.md](README_MASTER.md#php-configuration-phpini).

## AI Identification Microservice Setup and Execution Instructions

Open two separate terminal windows to run both services and job queue simultaneously.

> **Note:** get the "_class_statistics_without_test.csv_" from teammate, place it under "herbarium_digitisation/storage/app/public/identification_pipeline". Otherwise identification.tsx won't render.

> **Note:** get the 3 files (_best_bioclip_last_trans.pt, class_text_features.pt, stageA_valid_final_best.pth_) from teamates, place it under "ai_service_identification/models", create the folder if not exist

### Terminal 1: AI Identification Microservice

```bash
# 1. Navigate to the service directory
cd ai_service_identification/

# 2. Create and activate the virtual environment
python -m venv .venv
.venv\Scripts\activate

# 3. Install required dependencies
pip install -r requirements.txt

# 4. Start the microservice
python -m uvicorn app.main:app --host 0.0.0.0 --reload --port 8001
```

> **Important:** always include `--host 0.0.0.0`. Without it, uvicorn binds to `127.0.0.1` only, and Laravel (which reaches this service via your LAN IP in `.env`'s `IDENTIFICATION_API_URL`) will fail to connect with a connection-refused/timeout error even though the service looks like it's running fine.

---

### Terminal 2: Job queue

```bash
# 1. Navigate to the digitization directory
cd herbarium_digitasation/

# 2. Run database migrations to create required tables
php artisan migrate

# 3. Start the background job worker
php artisan queue:work identification_database --queue=identification
```

---

---

## Leaf Measurement Microservice

### 1. Clone the Herbascan repo (fork of LeafMachine2):

```
git clone https://github.com/HerBioScan/HerBioScan-Segmentation.git
```

### 2. In the Herbascan repo, Create and activate virtual environment

```
python -m venv .venv
.venv\Scripts\Activate.ps1
```

### 3. Upgrade pip and install uv (fast package installer)

```
python -m pip install --upgrade pip setuptools wheel
python -m pip install uv
```

### 4. Install main dependencies

```
uv pip install -r requirements.txt
```

_Note: Use `pip install` if you prefer not to install uv_

### 5. Install specific required packages

```
uv pip install "git+https://github.com/waspinator/pycococreator.git@fba8f4098f3c7aaa05fe119dc93bbe4063afdab8#egg=pycococreatortools"
uv pip install "pycocotools>=2.0.5"
uv pip install "opencv-contrib-python-headless==4.7.0.72"
uv pip install "vit-pytorch==0.37.1"
```

### 6. Install PyTorch with CUDA 12.1 support

```
uv pip install torch==2.3.1 torchvision==0.18.1 torchaudio==2.3.1 --index-url https://download.pytorch.org/whl/cu121
```

### 7. Run the microservice

```
uvicorn api.main:app --reload --port 9000
```

---

# Image Quality Check (IQC) Microservice

The IQC service evaluates uploaded images before downstream processing.

### 1. Go to the IQC service directory

```
cd image_quality_check
```

### 2. Create and activate a virtual environment

```
python -m venv .venv
.venv\Scripts\Activate.ps1
```

### 3. Install dependencies

```
python -m pip install --upgrade pip
pip install -r requirements.txt
```

### 4. Run the IQC service

```
uvicorn app.main:app --host 0.0.0.0 --port 9001 --reload
```

### 5. Run a queue worker for IQC dispatch

```
cd herbarium_digitisation
php artisan queue:work --queue=iqc,default
```

---

# OCR Pipeline Microservice

The OCR service is a single GPU-backed FastAPI service (GLM-OCR) that runs
YOLO text-region detection -> GLM-OCR -> multistage classifier (regex/taxonomy + guided LLM)
and sends async callbacks to Laravel. There is one engine; no `ocr_engine` / `fallback_policy` request fields.

Remember to install requirements.txt, and run cuda_check.py to ensure GPU is connected. A GPU is required.
The GLM-OCR weights must be placed locally in `digitisation_pipeline/models/glm-ocr` (no downloader is provided).

### 1. Go to the OCR pipeline directory

```
cd digitisation_pipeline
```

### 2. Create and activate a virtual environment

```
python -m venv .ocr-venv
.ocr-venv\Scripts\Activate.ps1
```

### 3. Install dependencies

```
python -m pip install --upgrade pip
pip install -r requirements.txt
```

### 4. Go to the app directory and run the GPU sanity check

```
cd app
python cuda_check.py
```

### 5. Build the categorization guide's RAG index

```
cd app
python build_guide_index.py
```

This indexes `resources/categorization_guide/{rules,examples}/*.yaml` into a local
Chroma collection (`app/categorization_guide_db/`, gitignored) that Pass 2's guided
LLM step retrieves from. It's not built automatically on every run of the service —
run it once after cloning, and re-run it whenever you add or edit guide YAML. If you
skip this, the OCR service still starts and runs fine, but silently with **no**
RAG guidance at all (the guide fails soft on an empty collection, no error, no log).
The Docker image bakes this same step at build time instead (see `Dockerfile`), so
this manual step only applies to the local non-Docker dev setup. First run needs
network access to download the `all-mpnet-base-v2` embedding model into `hf_cache/`.

### 6. Run the OCR service

```
python -m uvicorn app:app --reload --host 0.0.0.0 --port 8002
```

### 7. Pull the LLM model and start Ollama for LLM Cross Checking

```
ollama pull qwen2.5:7b-instruct
```

Then ensure Ollama is running before starting the OCR service.

### Common Debug

```
Get-NetConnectionProfile
Set-NetConnectionProfile -NetworkCategory Private
```

Sets connection profile to Private, which allows communication between IPs on the same subnet. This issue pops up if u are on mobile hotspot.

```
netsh advfirewall firewall add rule name="Allow 8002" dir=in action=allow protocol=TCP localport=8002
```

This command allows firewall rules to specific ports to allow communication explicitly.

DO NOT RUN THE OCR SERVICE WITHOUT GPU

## Local Herbarium Sheet Images

The homepage gallery and plant detail pages serve images from local storage rather than external URLs to avoid network lag. These image files are **not committed to the repo** — you need to set them up manually after cloning.

### Folder structure

```
herbarium_digitisation/storage/app/public/herbarium-sheets/
├── originals/    ← full-resolution source images (10–35 MB each)
└── thumbnails/   ← auto-generated compressed versions (~300 KB each)
```

### First-time setup (after cloning or migrate:fresh --seed)

1. **Get the original images** from a teammate (ask for the `herbarium-sheets/originals/` folder) and place them at:

   ```
   herbarium_digitisation/storage/app/public/herbarium-sheets/originals/
   ```

   **Get image_mapping.csv** from a teammate and place them at:

   ```
   herbarium_digitisation/app/Console/util/
   ```

2. **Create the storage symlink** (only needed once per machine):

   ```
   cd herbarium_digitisation
   php artisan storage:link
   ```

3. Next, go to php.ini in XAMPP and uncomment (remove the ;) at the package that says gd, as the package is installed but disabled by default. Then, **generate thumbnails** from the originals:

   ```
   php artisan herbarium:generate-thumbnails
   ```

4. **Link the images to database records** (run this after every `migrate:fresh --seed` too):
   ```
   php artisan herbarium:link-local-images
   ```
   You should see `Linked: 22, No local file found: 178` if all originals are present.

### Adding new images later

Drop new files into `originals/`, then run (do not run if you already have thumbnails generated):

```
php artisan herbarium:generate-thumbnails
php artisan herbarium:link-local-images
```

> **Note:** Without the images, the homepage gallery and recent species grid will be empty — the app still works, those sections just won't show cards.

---

## Species Distribution Models (SDM)

The `/species-distribution` page, the specimen-detail map inset, and the range-overlay toggle on `/map` display habitat suitability rasters produced offline by the standalone R pipeline in `sdm_pipeline/`. The pipeline itself never talks to Laravel — a finished pipeline run's outputs are published into the app's database/storage via a dedicated artisan command.

`sdm_pipeline/outputs/` (~200MB+) is **not committed to the repo** — it's generated data, not source.

### First-time setup

1. **Get the pipeline outputs** — run `python fetch_models.py --sdm` from the repo root (downloads them from the Hugging Face repo, ~13.6 GB, ~13.7 GB extracted), or ask a teammate for the `sdm_pipeline/outputs/` folder. Either way they live as a sibling of `herbarium_digitisation/`:

   ```
   COS40005_Computing_Technology_Project_A/
   ├── herbarium_digitisation/
   └── sdm_pipeline/
       └── outputs/
           ├── Dipterocarpus_caudiferus/
           ├── Dipterocarpus_gracilis/
           ├── ...
           └── summary_metrics_all_species.csv
   ```

   If you put it somewhere else, set `SDM_PIPELINE_OUTPUT_PATH` in `herbarium_digitisation/.env` instead.

2. **Check `herbarium_digitisation/.env`** — already templated in `.env.example`:

   ```
   SDM_PIPELINE_OUTPUT_PATH=../sdm_pipeline/outputs
   SDM_OUTPUTS_DISK=local
   SDM_OUTPUTS_PREFIX=sdm
   ```

   `SDM_OUTPUTS_DISK=local` works out of the box — no SeaweedFS/S3 setup needed for this feature; Laravel's local disk already serves short-lived signed URLs (checked: `Storage::disk('local')->temporaryUrl()` returns a signed `/storage/...` URL; see `sdm_pipeline/SETUP.md`).

   `SDM_OUTPUTS_DISK=s3` also works and puts the rasters in SeaweedFS instead of `storage/app/private/sdm`. Either way `sdm:publish` **copies** the rasters, so budget ~13.7 GB of extra disk for the published copy on top of `sdm_pipeline/outputs/`. In the Docker stack an `s3` copy lives inside Docker's virtual disk (`docker_data.vhdx`), which grows but never shrinks on its own. After editing `.env`, run `docker compose up -d` so the containers are recreated (`env_file` is only read when a container is created).

3. **Seed the database** (skip if you already ran `migrate:fresh --seed` after placing the pipeline outputs):

   ```
   cd herbarium_digitisation
   php artisan migrate:fresh --seed
   ```

   `plant_species` must contain the matching species before publishing, or every species comes back unmatched.

4. **Shrink the rasters for the web** (one-time per `outputs/` folder — skip this and the site still works, just loads each species' raster in ~20s instead of ~1s):

   ```
   cd sdm_pipeline
   py -m venv .venv
   ./.venv/Scripts/python.exe -m pip install -r requirements.txt
   ./.venv/Scripts/python.exe scripts/export_web_rasters.py
   cd ../herbarium_digitisation
   ```

   Why: the pipeline's rasters are its full-resolution model output (e.g. ~43M cells, 20-48MB each) — far more detail than `/species-distribution`'s map can ever show, and `SuitabilityMapLayer.tsx` downloads and decodes the whole thing client-side before rendering anything. This script writes a downsampled, compressed copy (`web/<dotname>.<suffix>.web.tif`, ~35-40x smaller, same value meaning) that `sdm:publish` below prefers automatically. See `sdm_pipeline/README.md`'s "Web-optimized raster export" section for details, and `sdm_pipeline/RASTER_WEB_OPTIMIZATION_REPORT.md` for the full investigation.

   Separately, clicking the map's "Environmental Conditions" feature needs its own precomputed lookup grid (`scripts/export_env_lookup.py`) built from `data/env/predictors_full.tif` — an early-pipeline file most machines won't have (not part of `outputs/`, not fetched by `fetch_models.py --sdm`). Skippable like the step above; see `sdm_pipeline/README.md`'s "Environmental-conditions lookup export" section if you have that file.

5. **Publish the pipeline outputs**:

   ```
   php artisan sdm:publish --dry-run   # preview: should list all species as matched, none "[unmatched]"
   php artisan sdm:publish             # uploads the .tif rasters + writes species_distribution_models rows
   ```

   Re-run with `php artisan sdm:publish --force` to re-upload files that already exist on the target disk (e.g. after a pipeline rerun with updated rasters, or after running step 4 for the first time on an already-published `outputs/` folder).

<<<<<<< Updated upstream
   Running the Docker stack? Run the same commands inside the `app` container, e.g. `docker compose exec app php artisan sdm:publish` (`sdm_pipeline/outputs` is bind-mounted into it read-only). After a successful publish the rasters are served from the target disk and the app no longer reads `sdm_pipeline/outputs/`.

5. **Enable the map-click environmental lookup** (optional). Clicking the map on `/species-distribution` shows nine climate and soil values for that point (temperature and precipitation bioclim variables, soil carbon, sand, nitrogen). They come from a small precomputed grid, `outputs/env_lookup/`, which is **not** part of the downloaded outputs and has to be generated once. Until it is published, a click returns "Environmental data is not published yet"; everything else works.

   ```
   python fetch_models.py --sdm        # also fetches sdm_pipeline/data/env/predictors_full.tif (~1.8 GB)
   cd sdm_pipeline
   py -m venv .venv
   ./.venv/Scripts/python.exe -m pip install -r requirements.txt   # rasterio, numpy
   ./.venv/Scripts/python.exe scripts/export_env_lookup.py          # writes outputs/env_lookup/
   cd ../herbarium_digitisation
   php artisan sdm:publish             # uploads env_lookup/; already-published rasters are skipped
   ```

   `predictors_full.tif` is only needed to generate the grid; once it is published the raster can be deleted. The app downloads the grid once to `storage/app/sdm-env-lookup/` and caches it there indefinitely, so if you re-publish a changed grid, delete that folder. Details: `sdm_pipeline/README.md`.

=======
>>>>>>> Stashed changes
6. **View it** — visit `/species-distribution`, switch between the layer buttons (Continuous / Binary TSS / Binary ROC / Uncertainty), and check the map inset on a specimen detail page plus the overlay toggle on `/map` for a specimen belonging to a published species.

### Regenerating the pipeline outputs from scratch

A separate, much longer process (occurrence data → environmental predictors → model training → projection) — see `sdm_pipeline/README.md`. You don't need R installed just to publish an existing `outputs/` folder.

---

## Security — Microservice Callback Tokens

Internal callback routes (`/api/internal/iqc/jobs`, `/api/internal/ocr/jobs`, `/api/internal/herbascan/jobs`) are protected by shared secret bearer tokens. Each microservice must send its token in every callback request or Laravel returns 401.

### Setup

**1. Generate tokens** (run once, keep the output):

```powershell
php artisan tinker --execute="echo implode(PHP_EOL, ['HERBASCAN_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'IQC_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'OCR_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'IDENTIFICATION_API_KEY='.bin2hex(random_bytes(32))]);"
```

**2. Add to `herbarium_digitisation/.env`:**

```
HERBASCAN_CALLBACK_TOKEN=<generated>
IQC_CALLBACK_TOKEN=<generated>
OCR_CALLBACK_TOKEN=<generated>
IDENTIFICATION_API_KEY=<generated>
```

**3. Add matching token to `image_quality_check/.env`:**

```
IQC_CALLBACK_TOKEN=<same value as above>
```

**4. Add matching token to `digitisation_pipeline/.env`:**

```
OCR_CALLBACK_TOKEN=<same value as above>
```

**5. Add matching token to Herbascan `herbascan/api/.env`** (note the different variable name — HerbaScan reads `LARAVEL_CALLBACK_TOKEN` and silently ignores `HERBASCAN_CALLBACK_TOKEN`):

```
LARAVEL_CALLBACK_URL=http://<laravel-host>:8000/api/internal/herbascan/jobs
LARAVEL_CALLBACK_TOKEN=<same value as HERBASCAN_CALLBACK_TOKEN above>
HERBASCAN_API_KEY=<same value as Laravel's HERBASCAN_API_KEY>
```

`HERBASCAN_API_KEY` is the other direction (Laravel → HerbaScan) and gates `/api/v1/measure` and `/api/v1/digitisation/*`; empty means those return 401. In Docker, `LARAVEL_CALLBACK_URL` must be reachable from inside the container (`http://app:8000/...`, not `localhost`); the compose file wires the URL and token, but not `HERBASCAN_API_KEY`. See `handover/QUICKSTART.md` and `handover/DEPLOYMENT_HANDBOOK.md`.

**6. Add matching key to `ai_service_identification/.env`** (copy from `.env.example`):

```
IDENTIFICATION_API_KEY=<same value as above>
```

> If a token env var is missing or empty, Laravel returns 500 (misconfigured) rather than silently accepting the request.
>
> `IDENTIFICATION_API_KEY` works the other way round: identification has no callbacks, so Laravel sends the key as `X-Service-Token` on `/predict` and `/heatmap` and the service answers 401 without it. Leaving it empty on both sides disables the check (the service logs a warning); set `SERVICE_AUTH_REQUIRED=true` on the service to refuse to start without it.

---

## Database Setup

1. `php artisan migrate` creates the database schema
2. `php artisan db:seed` runs the seeder
3. `php artisan migrate:fresh --seed` drops whatever schema that has been created and reruns all migrations with seed

- ! please note that all migration files are ran in the order that you see in the file directory, from earliest timestamp to latest. this means that
  you can change the order of migrations by simply changing the timestamp of the migration file !
- ! tables with foreign keys need to have those foreign keys declared FIRST in ANOTHER migration before being used in that current one!
- ! you can make new migration file with `php artisan make:migration create<table_name>`. for example, `php artisan make:migration create_inferences_table`.

## Data Analytics Setup

1. run `npm install leaflet react-leaflet`
2. run `npm install -D @types/leaflet`

# Running the Application

1. `cd herbarium_digitisation` dir
2. run `php artisan storage:link`
3. run `php artisan serve --host 0.0.0.0 --port 8000` for the backend
4. run `npm run dev` for the frontend
5. change the `vite.config.ts` to server's IP address

## Debug

- Clear cache `php artisan optimize:clear`

---

## Mobile Phone-Scan Upload

Lets a logged-in user scan a QR code with their phone to upload specimen photos directly, without installing anything or logging in on the phone. The QR encodes a Laravel signed URL (`/scan`) valid for 60 minutes, scoped to the desktop user's account.

### Requirements to actually use it

1. **You must be logged in** on the desktop — the "Upload from phone" button (on `/digitalisation`) is hidden/disabled otherwise, since the link-minting endpoint (`/api/mobile-scan-link`) requires an authenticated session.
2. **Phone must be on the same Wi-Fi/LAN** as the machine running `php artisan serve`. Find your machine's LAN IP with `ipconfig` (Windows) and make sure `APP_URL` in `.env` uses that IP, not `localhost` — e.g. `APP_URL=http://192.168.x.x:8000`. If `APP_URL` still says `localhost`, the signed link generated for the phone will be unreachable from it.
3. **Windows Firewall must allow inbound TCP on port 8000** (and 5173 for Vite, if the desktop page itself is being loaded over LAN too). By default Windows blocks unsolicited inbound connections from other LAN devices even when `php artisan serve --host 0.0.0.0` is bound and working fine for the local machine. Run in an **elevated** PowerShell:
   ```powershell
   New-NetFirewallRule -DisplayName "Laravel Dev Server (8000)" -Direction Inbound -Protocol TCP -LocalPort 8000 -Action Allow -Profile Private
   ```
   Same `Set-NetConnectionProfile -NetworkCategory Private` note from the OCR debug section above applies here too if you're on a mobile hotspot.
4. **Windows Firewall + network profile also apply** — see `Get-NetConnectionProfile` / `Set-NetConnectionProfile -NetworkCategory Private` above if the phone can't reach the server at all.

### Accepted photos

`jpg`, `jpeg`, `png`, `tiff`, `tif`, `heic`, `heif`, `webp` — up to 100MB per file, multiple photos per batch (camera shots accumulate one at a time via repeated "Take Photo" taps; "Choose from Gallery" supports multi-select in one go). Originals are stored as-is — no resizing/recompression, only a separate thumbnail is generated.

### Troubleshooting

- **QR/link stopped working after a while** — links expire 60 minutes after being minted; re-open the "Upload from phone" dialog on desktop to get a fresh one.
- **Page loads but Upload silently does nothing / reloads blank** — a validation error occurred (e.g. unsupported file type) and got flashed to session; the page now displays it as a red banner, so check that first.
- **Nothing happens on the phone at all, no error page** — almost always the firewall rule (step 3) or `APP_URL` (step 2) above.

---

## PDF Label Generation

`/labels` (sidebar: Sheet Digitisation) generates a print-ready herbarium specimen label PDF, filled entirely client-side with `pdf-lib` — no server-side PDF library involved.

Two modes: **Existing Specimen** (pick a sheet via a search dialog; fields load from `GET /api/labels/sheets/{sheet}`) or **Manual Entry** (fill the same fields for a specimen that isn't digitised yet). Both share one form — the manual-annotation field set minus `genus`/`region`/`country` (the template has no place for them), plus `habitat` and `notes` mapped from `herbarium_sheets.habitat`/`.plant_description`. `locality`+`coordinates` and `habitat`+`elevation` stay as separate editable fields but print combined on one line each, since the template only has one printed line for each pair.

A live preview re-renders (debounced ~400ms after the last edit) next to the form before you download. Pick a size — A6, 4×6in postcard, or custom mm/in — and when printing, select **Actual Size / 100%, no scaling** in the print dialog, since most viewers default to "fit to page" and will silently override the exact physical size otherwise.

The template file lives at `herbarium_digitisation/public/templates/herbarium_label_template.pdf` (small, committed normally — unlike the SDM outputs/herbarium images above, it isn't excluded from the repo). Field coordinates are hand-measured against this file in `resources/js/lib/pdf/labelTemplateCoordinates.ts`; replacing the template means re-measuring them. If the template file is missing, the page shows an alert and disables the download button instead of failing silently.

Every download is logged (best-effort, doesn't block the download if logging fails) to a `label_generations` table — who generated it, when, for which specimen, and at what size — viewable team-wide under the **History** tab on the same page. Needs the migration:

```bash
cd herbarium_digitisation
php artisan migrate   # creates label_generations
```

---

# Testing

Tests use **Pest PHP** with SQLite in-memory database. No external services needed.

## Setup

From `herbarium_digitisation/` directory. No extra config — `phpunit.xml` already sets `DB_CONNECTION=sqlite` and `DB_DATABASE=:memory:`.

## Run All Tests

```bash
cd herbarium_digitisation
php vendor/bin/pest --no-coverage
```

## Run Unit Tests Only

```bash
php vendor/bin/pest tests/Unit --no-coverage
```

## Run Feature Tests Only

```bash
php vendor/bin/pest tests/Feature --no-coverage
```

## Run a Specific Test File

```bash
php vendor/bin/pest tests/Unit/Services/OcrJobStateServiceTest.php --no-coverage
```

## Run a Specific Test by Name

```bash
php vendor/bin/pest --filter "normalizeStatus" --no-coverage
```

## Run with Coverage Report

Requires Xdebug or PCOV extension.

```bash
php vendor/bin/pest --coverage
```

## Test Structure

```
tests/
├── Unit/
│   ├── Actions/          # Fortify CreateNewUser, ResetUserPassword
│   ├── Concerns/         # PasswordValidationRules, ProfileValidationRules traits
│   ├── Controllers/      # Auth, Dashboard, Map, Details, Predict, DigitisationResult,
│   │                     # ImageQualityCheckCallback, OcrJobCallback controllers
│   ├── Jobs/             # DispatchImageQualityCheckJob
│   ├── Middleware/        # VerifyCallbackToken, VerifyIqcCallbackToken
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

## End-to-End Tests (Playwright)

Browser tests that drive the real app. They are separate from the Pest suite above and live in `herbarium_digitisation/tests/e2e/`; the Playwright config is `playwright.config.ts` at the **repo root**. They need only PHP and PostgreSQL: no Herbascan, IQC, OCR, GPU, Ollama, S3, queue worker or Reverb.

The test run starts its own Laravel server on port **8100** against a separate database, `herbarium_e2e`, which it wipes and re-seeds (`migrate:fresh --seed` plus `E2eSeeder`) on every run. Your dev server (8000) and `herbarium_db` are never touched.

**Requirements**

- PHP 8.2+ with the `pgsql`/`pdo_pgsql` and **`gd`** extensions. Without `gd` the seeder silently skips the segmentation-review jobs and those specs fail.
- PostgreSQL running locally, Node + npm, Composer.

**One-time setup**

```bash
cd herbarium_digitisation && composer install && npm install    # app dependencies
cd .. && npm install                                            # Playwright (repo root)
npx playwright install chromium                                 # test browser
```

1. In `herbarium_digitisation/`: `cp .env.example .env`, set the `DB_*` values (`DB_CONNECTION=pgsql`) and run `php artisan key:generate`. The test app reuses that `.env` host and credentials and overrides only the database name.
2. Create an **empty PostgreSQL database named `herbarium_e2e`** on the same server (the DB user must be able to wipe it).

**Each run** (from the repo root)

```bash
npm run e2e:build   # rebuild the frontend; needed whenever UI code changed (~2 min)
npm run e2e         # everything except @real specs (~7 min)
npm run e2e:ui      # same, in Playwright's interactive UI
npx playwright test browse/segmentation-edit.spec.ts   # one file
npx playwright show-report                             # open the report after a failure
```

**Things that trip people up**

- **Rebuild first.** Specs assert UI text; a stale `public/build` makes them fail against old wording. If `npm run dev` is running (`public/hot` exists) the tests use its assets instead, so don't run the dev server during a test run.
- **Run it on a quiet machine.** `php artisan serve` handles one request at a time; heavy work in the background (a build, a model run) can push a test past its timeout.
- **Port 8100 must be free** (override with `E2E_PORT`). Seeding can take a minute; the server start timeout is 5 minutes.
- Specs tagged `@real` need the live microservices and are excluded; run them with `npm run e2e:real`.

The accounts the tests use, conventions, known app bugs and further gotchas are in [`herbarium_digitisation/tests/e2e/E2E_README.md`](herbarium_digitisation/tests/e2e/E2E_README.md).
