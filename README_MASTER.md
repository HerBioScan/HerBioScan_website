# Herbarium Digitisation Platform — Master Setup Guide

Herbarium specimen digitisation monorepo. One Laravel/React main app plus four independent microservices.

> **Start with the shorter guides.** [`docs/INSTALLATION_MANUAL.md`](docs/INSTALLATION_MANUAL.md)
> (Docker vs. native, one-command setup) and, for the full walkthroughs,
> [`handover/QUICKSTART.md`](handover/QUICKSTART.md) (Docker) and
> [`handover/QUICKSTART-DEV.md`](handover/QUICKSTART-DEV.md) (native) are the maintained
> setup paths. This document is the deeper reference. For using the app, see
> [`docs/USER_MANUAL.md`](docs/USER_MANUAL.md). The product is now called **HerBioScan**;
> "Herbascan" below is the leaf-measurement service (sibling repo `HerBioScan-Segmentation`).
> Where this guide and the manuals above disagree, the manuals win.

| Directory                                       | Stack                                                           | Port        |
| ----------------------------------------------- | --------------------------------------------------------------- | ----------- |
| `herbarium_digitisation/`                     | Laravel 12 + React 19 (Inertia) — main app                     | 8000        |
| `ai_service_identification/`                  | Python 3.11 / FastAPI — plant ID                               | 8001        |
| `digitisation_pipeline/`                      | Python 3.11 / FastAPI — GLM-OCR + LLM (GPU required)           | 8002        |
| `image_quality_check/`                        | Python 3.11 / FastAPI — image quality check (IQC)              | 9001        |
| `colour_correction/`                          | Python 3.11 / FastAPI — colour correction (CC), runs after IQC | 9002        |
| `sdm_pipeline/`                               | R — species distribution model pipeline (offline, standalone)  | —          |
| Herbascan (separate repo, fork of LeafMachine2) | Python                                                          | 9000        |

SeaweedFS (S3-compatible object storage) serves ports **8333** (S3 API) / **8888** (filer UI).

---

## 1. Prerequisites

- [ ] PHP **8.2.35** (not just "8.2+": earlier 8.2.x builds have two critical unauthenticated RCE vulnerabilities, and 8.2 reaches end-of-life 2026-12-31), Composer — see [§2](#2-main-app--install--configure) if Composer isn't installed yet
- [ ] Node.js 20+, npm
- [ ] PostgreSQL (local install **or** Docker) — see [§3](#3-database-postgresql)
- [ ] SeaweedFS — see [§4](#4-seaweedfs-object-storage)
- [ ] Python 3.11 + `venv` (for each microservice)
- [ ] Docker Desktop — only if using the Docker Postgres option
- [ ] R + RTools — only if regenerating SDM pipeline outputs from scratch (see [§10](#10-sdm-pipeline-regenerating-outputs-from-scratch))
- [ ] NVIDIA GPU (the GLM-OCR weights in `digitisation_pipeline/models/glm-ocr` are fetched by `python fetch_models.py`) — see [§7.3](#73-ocr-pipeline-port-8002)
- [ ] Ollama — see [§7.3](#73-ocr-pipeline-port-8002)

---

## 2. Main App — Install & Configure

```bash
cd herbarium_digitisation
composer install
npm install
cp .env.example .env
php artisan key:generate
```

### PHP configuration (`php.ini`)

A fresh XAMPP PHP install ships a stock `php.ini` with **every extension commented out**, so `composer install` fails ("openssl extension is required") and the app can't boot. After installing or upgrading PHP (e.g. `C:\xampp\php`), open `php.ini` and remove the leading `;` from:

```ini
extension=curl          ; Guzzle, pusher-php-server, HTTP clients to the microservices
extension=fileinfo      ; Flysystem, mime_content_type() in UploadStorageService
extension=gd            ; Intervention Image (Gd driver), ComponentCropService, thumbnails
extension=mbstring      ; Laravel, Intervention Image
extension=exif          ; must come after mbstring; EXIF orientation of uploaded sheets
extension=openssl       ; Laravel encryption, WebAuthn, Composer HTTPS
extension=pdo_pgsql     ; DB_CONNECTION=pgsql (see §3)
extension=pgsql
extension=zip           ; ZipArchive: annotation export, PCD-archive migration
```

The remaining requirements (`ctype`, `dom`, `filter`, `hash`, `iconv`, `json`, `libxml`, `pcre`, `session`, `simplexml`, `tokenizer`, `xml`, `xmlwriter`) are built in and already on. `pdo_mysql`, `intl`, `sodium` and `sqlite` are **not** needed.

**Limits.** Only needed if you start the server with bare `php artisan serve` (what `start-dev.ps1` does). `composer serve` / `composer dev` pass these on the command line instead (see [§6](#6-run-the-main-app)).

```ini
upload_max_filesize = 500M   ; stock 2M
post_max_size       = 500M   ; stock 8M
memory_limit        = 1024M  ; stock 128M; high-res sheets need it for image processing
max_execution_time  = 300    ; stock 30
```

Optional: `zend_extension=opcache` (speed only) and `date.timezone = UTC` (the app sets its own timezone).

Close and reopen your terminal, and restart any running `artisan serve`, queue worker and Reverb process. Verify with `php -m` (all of the above should be listed) and `composer check-platform-reqs` from `herbarium_digitisation/`.

---

## 3. Database (PostgreSQL)

### Option A — Local PostgreSQL

1. Install from [postgresql.org/download/windows](https://www.postgresql.org/download/windows/). During setup: set a password for the `postgres` superuser, keep default port `5432`, install **pgAdmin 4** when offered. Runs as a Windows service — starts automatically.
2. In pgAdmin 4: **Servers** → connect → right-click **Databases** → **Create > Database**, name it `herbarium_db`.
3. Enable PHP Postgres extensions (already listed in [PHP configuration](#php-configuration-phpini) above) — open `php.ini` (e.g. `C:\xampp\php\php.ini`), remove the leading `;` from:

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

   > `migrate:fresh` drops every table, including `sheet_thumbnail_path`/
   > `photo_thumbnail_path` — re-seeding alone brings the gallery images back
   > but not their thumbnails, since those are a separate link written by
   > `herbarium:generate-thumbnails`, not by the seeders. Every time you run
   > `migrate:fresh --seed` (not just the first time), follow it with
   > [§5's thumbnail step](#5-herbarium-sheet--field-photo-images) or the
   > homepage gallery stays empty even though the images are still on
   > SeaweedFS.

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

> Same caveat as Option A step 5: this drops `sheet_thumbnail_path`, so follow
> it with [§5's thumbnail step](#5-herbarium-sheet--field-photo-images) every
> time, not just on a first-time setup.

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

   `C:\seaweedfs\data` (the `-dir` below) must exist before the first run — this build of `weed.exe` does not create it automatically and fails immediately (`Check Meta Folder ... Writable: ... The system cannot find the file specified`). Since `weed.exe` runs in its own window, the crash is easy to miss — it opens and closes within about a second, so `start-dev.ps1`'s stack looks like it started fine even when SeaweedFS didn't. Create it once (persists across restarts):

   ```powershell
   mkdir C:\seaweedfs\data
   ```

   ```powershell
   C:\seaweedfs\weed.exe server -filer -s3 -s3.config=C:\seaweedfs\s3.json -dir=C:\seaweedfs\data -volume.port=8081 -master.port=9333 -filer.port=8888 -s3.port=8333
   ```

   > Ports 9000/9001 are reserved for Herbascan/IQC — SeaweedFS uses 8333 (S3 API) and 8888 (filer UI).
   >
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
   AWS_ENDPOINT=http://127.0.0.1:8333
   AWS_USE_PATH_STYLE_ENDPOINT=true
   DIGITISATION_OUTPUTS_DISK=s3
   ```

   > Use `127.0.0.1`, not `localhost` — if `localhost` resolves to `::1` (IPv6) first and
   > `weed.exe` isn't bound to IPv6, every S3 call fails with `cURL error 7: Failed to
   > connect to localhost port 8333` even though the server is up and reachable on IPv4.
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

## 5. Herbarium Sheet & Field Photo Images

The homepage gallery, plant detail pages, and map need real specimen images — **not committed to the repo**, set up manually.

1. **Get the originals** with `python fetch_models.py --images` (needs `pip install huggingface_hub`; downloads and extracts both zips into the folders below, skipping any that already exist), or from a teammate, or from the [`BlueSR/HerbaScan_Weights`](https://huggingface.co/BlueSR/HerbaScan_Weights/tree/main) HF repo root (`herbarium-sheets.zip`, `field-photos.zip`, `seeder_image_mapping.csv`) — extract the zips into `herbarium-sheets/originals/` and `field-photos/originals/` folders, place at:

   ```
   herbarium_digitisation/storage/app/public/herbarium-sheets/originals/
   herbarium_digitisation/storage/app/public/field-photos/originals/
   herbarium_digitisation/app/Console/util/seeder_image_mapping.csv
   ```
2. `php artisan storage:link` (once per machine).
3. Make sure `extension=gd` is enabled in `php.ini` (see [PHP configuration](#php-configuration-phpini)) — installed but disabled by default.
4. **Push to SeaweedFS**: run `php artisan storage:migrate-to-s3` (see §4 step 6) to move the originals off local disk. SeaweedFS (`weed.exe`, §4) must be running for this and for every step after it.
5. **Seed the database.** `HerbariumSheetsSeeder`/`FieldPhotosSeeder` read `seeder_image_mapping.csv` directly and set `sheet_original_path`/`photo_original_path` on every row whose GBIF source URL is present in the mapping — this happens automatically as part of seeding, no separate linking command needed.
6. **Generate thumbnails**, which also writes `sheet_thumbnail_path`/`photo_thumbnail_path` back onto the matching DB rows:

   ```bash
   php artisan herbarium:generate-thumbnails
   php artisan herbarium:generate-thumbnails --force   # overwrite existing
   ```

   > Run this again every time you re-run `migrate:fresh --seed` (§3), not
   > just on first-time setup. `migrate:fresh` drops the whole DB, including
   > `sheet_thumbnail_path`/`photo_thumbnail_path` — the originals and any
   > already-generated thumbnails stay on SeaweedFS (step 4 is unaffected),
   > but nothing points the new rows at them until this command re-links
   > them. Skipping it is why the homepage gallery can go empty again after
   > a fresh seed even though the images were never deleted.
   >
   > If this fails with `Allowed memory size of 134217728 bytes exhausted`
   > (`BinaryImageDecoder.php`), your terminal's `php.ini` isn't using the
   > `memory_limit = 1024M` from [PHP configuration](#php-configuration-phpini)
   > yet (stock PHP ships 128M, too little to decode a high-res scan) —
   > either reopen your terminal after that edit, or bypass it once with
   > `php -d memory_limit=-1 artisan herbarium:generate-thumbnails`.

Full recreate sequence, once the originals + `seeder_image_mapping.csv` are in place and SeaweedFS is running:

```bash
php artisan storage:migrate-to-s3
php artisan migrate:fresh --seed
php artisan herbarium:generate-thumbnails
```

> Without images, the app still works — the homepage gallery and recent-species grid just show no cards.

---

## 6. Run the Main App

```bash
npm run build
php artisan serve
```

Visit `http://localhost:8000`.

> **Large uploads:** bare `php artisan serve` uses the default `php.ini` limits (2 MB uploads), so high-res
> scans fail. Use `composer serve` (or `composer dev`) instead — it starts the server with
> `upload_max_filesize`/`post_max_size` = 500M, no `php.ini` edits needed.

For active frontend development, run these in separate terminals instead of `npm run build`:

```powershell
php artisan serve --host 0.0.0.0 --port 8000    # backend
npm run dev                                       # Vite + React, hot reload
php artisan queue:work --queue=iqc,cc,default     # required for IQC + colour correction jobs
php artisan reverb:start                          # WebSocket server, port 8080 — real-time job status
```

### All-at-once (after first-time setup)

```powershell
powershell -ExecutionPolicy Bypass -File .\start-dev.ps1
```

Ollama and the OCR pipeline (GLM-OCR, GPU required) start automatically (pass `-SkipOllama`/`-SkipOcr` to skip). Herbascan is opt-in — the script prompts `Start <service>? (y/N)` if its prerequisite (`-HerbascanPath` existing) is met; answer `n` or pass `-SkipHerbascan` to skip without the prompt. Other flags: `-SkipSeaweed`, `-SkipLaravel` (don't start `artisan serve`, e.g. when Apache serves port 8000), `-Redis` (also start the redis container) and `-UsePostgresDocker`.

### Debug

```bash
php artisan optimize:clear   # clear all caches
```

---

## 7. Microservices

### 7.1 AI Identification (port 8001)

> Get `bioclip2_latest.pth`, `class_text_features_gbif.pt`, `open_clip_pytorch_model.bin`, `stageA_valid_final_best.pth` from a teammate (or the [`BlueSR/HerbaScan_Weights`](https://huggingface.co/BlueSR/HerbaScan_Weights/tree/main/ai_service_identification/models) HF repo, `ai_service_identification/models/` folder) → place in `ai_service_identification/models/` (create the folder if missing).

```powershell
cd ai_service_identification
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python -m uvicorn app.main:app --host 0.0.0.0 --reload --port 8001
```

> **Always include `--host 0.0.0.0`.** Without it, uvicorn binds to `127.0.0.1` only. Laravel reaches this service via the LAN IP in `.env`'s `IDENTIFICATION_API_URL` (not `127.0.0.1`), so a loopback-only bind means every identification request fails with a connection-refused/timeout error, even though the service itself looks healthy. `start-dev.ps1` already passes this flag — this only bites when starting the service manually.

**Docker alternative** — skip the venv entirely if you'd rather pull a prebuilt image (still needs the same `models/` folder, mounted read-only):

```powershell
docker run --rm -p 8001:8001 -v ./models:/app/models:ro natalierobert/fyp-b-identification:cpu
# GPU: docker run --rm --gpus all -p 8001:8001 -v ./models:/app/models:ro natalierobert/fyp-b-identification:gpu
curl http://localhost:8001/health   # verify
```

Building from source instead of pulling: `docker compose up` from `ai_service_identification/` (GPU: `$env:RUNTIME="gpu"; docker compose -f docker-compose.yml -f docker-compose.gpu.yml up`). Env var `STAGE_A_THRESHOLD` (default `0.7`) sets the valid/invalid image confidence gate. Full detail: [`ai_service_identification/README.md`](ai_service_identification/README.md).

Needs its own queue worker + migrations:

```bash
cd herbarium_digitisation
php artisan migrate
php artisan queue:work identification_database --queue=identification
```

### 7.1b Species name cross-checking  

We are using WFO open source data. Run `python fetch_models.py --wfo` to download `name.tsv`, `taxon.tsv`, `synonym.tsv` and `metadata.json` (~600 MB) into `herbarium_digitisation/storage/app/wfo_plantlist_2026-06/` (inside Docker that folder is `/var/www/html/storage/app/wfo_plantlist_2026-06`), or go to [here](https://zenodo.org/records/20782718) and download `wfo_plantlist_2026-06.zip`. Log in via admin account and paste the absolute file path pointing to where you saved the extracted files.   
(e.g., C:\Users\Admin\Documents\wfo_plantlist_2025-12\)  

```bash
cd herbarium_digitisation
php artisan queue:work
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

Requires the `queue:work --queue=iqc,cc,default` worker from §6 running.

### 7.2b Colour Correction / CC (port 9002)

Runs automatically after IQC accepts a job's images — corrects colour against a
reference colour card (X-Rite ColorChecker Classic 24), one enrichment step per accepted
image. Non-blocking: if CC fails, the job's `cc_status` records the failure but digitisation
and submission proceed as normal. Deliberately standalone from IQC's code (no shared
classes) — see [`colour_correction/INTEGRATION_PLAN.md`](colour_correction/INTEGRATION_PLAN.md)
for the full design notes, including how to re-point the dispatch trigger if IQC is ever
removed.

```powershell
cd colour_correction
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 9002 --reload
```

Requires the `queue:work --queue=iqc,cc,default` worker from §6 running, and
`weights/herbarium_region.pt` — **not actually committed** (root `.gitignore` excludes
`colour_correction/weights`) — get this file from a teammate and place it there.

CC's detector also pulls `ultralytics/yolov5` from GitHub via `torch.hub.load()` on its
first run. The first call triggers an interactive "trust this repository?" prompt, which
hangs (`EOF when reading a line`) in any non-interactive launch (a background process, a
service, this script). Run the service once **interactively** first (a normal terminal,
not backgrounded) and answer `y`, or patch `colour_correct.py`'s `torch.hub.load(...)`
call to add `trust_repo=True` so it never prompts.

Only the `colorchecker_classic` profile (X-Rite ColorChecker Classic 24) is implemented —
`qpcard` is a stub. A photo shot against any other card type is not auto-detected and comes
back `skipped` (no error).

### 7.3 OCR Pipeline (port 8002)

Single GLM-OCR service: YOLO text-region detection → concat crops → GLM-OCR → multistage classifier (Pass 1 regex/taxonomy + Pass 2 RAG-guided LLM via Ollama), async callbacks to Laravel. GLM is the only engine — there are no `ocr_engine` / `fallback_policy` request fields. **Requires an NVIDIA GPU** and the GLM-OCR weights in `digitisation_pipeline/models/glm-ocr` (fetched by `python fetch_models.py`, which `quickstart.ps1`/`dev-quickstart.ps1` run for you; optional LoRA adapter via `GLM_ADAPTER_PATH`).

**Ollama required** for the LLM cross-checking step — install it from
[ollama.com/download](https://ollama.com/download) first (the app also runs a background
server); the commands below assume it's already installed and running.

```powershell
cd digitisation_pipeline
python -m venv .ocr-venv
.\.ocr-venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
cd app
python cuda_check.py     # verify GPU — do not run the OCR service without one
python -m uvicorn app:app --reload --host 0.0.0.0 --port 8002
```

> First startup also auto-downloads `sentence-transformers/all-mpnet-base-v2` from
> HuggingFace (used by the RAG feature) — not part of `requirements.txt`, just a runtime
> download the first time the app boots. Expect extra time/bandwidth on first launch.

Pull the LLM verification model (Ollama must already be installed and running — see above) with the model set in `.env`'s `LLM_MODEL` (currently `qwen2.5:7b-instruct` — not `llama3:8b`, changed after `llama3:8b` under-performed on schema compliance):

```bash
ollama pull qwen2.5:7b-instruct
```

**DO NOT run the OCR service without a GPU** — unoptimized and will freeze the machine.

NER was dropped in favour of a RAG-guided LLM extraction pass (`app/stages/guide.py`, `app/stages/pass2_llm.py`). The guide's Chroma index lives at `app/categorization_guide_db` — rebuild it after editing/adding YAML rule/example files under `resources/categorization_guide/`:

```bash
python app/build_guide_index.py
```

The pre-existing taxonomy-crosscheck RAG (`gbif_vector_db`) is separate and untouched.

GLM load settings: `GLM_MODEL_PATH`, `GLM_ADAPTER_PATH`, `GLM_DEVICE_MODE`/`GLM_GPU_INDEX` in `.env`; `bitsandbytes` (in `requirements.txt`) is used for the 4-bit quantized load. Note `qwen2.5:7b-instruct` above is the Ollama text LLM for Pass 2, unrelated to the removed Qwen VLM engine.

### 7.4 Leaf Measurement / Herbascan (port 9000, separate repo)

Lives outside this monorepo — clone as a sibling directory named `HerBioScan-Segmentation`
(`start-dev.ps1`/`update-ip.ps1` default to `..\HerBioScan-Segmentation`, override with
`-HerbascanPath` if yours is elsewhere). `dev-quickstart.ps1 -Profiles herbascan` does all of
the steps below for you. Full detail
(Docker, optional Detectron2 backend, phenology/censoring config) lives in the HerbaScan
repo's own `README.md` — this is the condensed path to a working `port 9000` service.

**0. Prerequisites** — Python ≥ 3.10, git, and (Windows) MSVC C++ Build Tools — needed to
compile SAM2/Detectron2 native ops.

**1. Clone**

```bash
git clone https://github.com/HerBioScan/HerBioScan-Segmentation.git
cd HerBioScan-Segmentation
python -m venv .venv
.venv\Scripts\Activate.ps1
```

**2. Core package** — pick **one** of `cpu` / `gpu` (both provide `onnxruntime`;
installing both in the same venv clobbers each other's files):

```bash
pip install -e ".[dev,cpu]"   # or: pip install -e ".[dev,gpu]"
```

Switching `cpu` → `gpu` later in the same venv doesn't reliably replace the CPU
`onnxruntime` wheel — `pip uninstall -y onnxruntime` first, then reinstall. Verify:
`python -c "import onnxruntime; print(onnxruntime.get_available_providers())"` must list
`CUDAExecutionProvider`.

**3. GPU torch** (only if `gpu` above — plain `pip install torch` is always the CPU wheel):

```bash
pip uninstall torch torchvision torchaudio
pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu128
```

(swap `cu128` for the series matching `nvidia-smi`'s driver). Verify:
`python -c "import torch; print(torch.cuda.is_available())"`.

> **Windows laptop GPU: pipeline dies silently mid-run, no traceback.** Windows' GPU
> driver timeout (TDR, 2s default) can kill a CUDA kernel outright on WDDM-driver GPUs —
> SAM2's attention-kernel fallback is a common trigger. Symptom: process just vanishes,
> `nvidia-smi` shows nothing after. Fix (elevated PowerShell, then **reboot**):
>
> ```powershell
> New-ItemProperty -Path "HKLM:\SYSTEM\CurrentControlSet\Control\GraphicsDrivers" -Name "TdrDelay" -Value 30 -PropertyType DWord -Force
> New-ItemProperty -Path "HKLM:\SYSTEM\CurrentControlSet\Control\GraphicsDrivers" -Name "TdrDdiDelay" -Value 30 -PropertyType DWord -Force
> ```
>
> A **different** silent-death cause on the same symptom: system RAM exhaustion (no GPU
> involved) — see the batch-size note at the end of this section.

**4. SAM2** (vendored, required — shipped config has `plantsam.enabled: true`):

```bash
pip install -e sam2/
```

**5. Reference ruler matcher** (required — shipped config has
`ruler.reference_match_enabled: true`; not on PyPI, separate extra):

```bash
pip install -e ".[ruler_match]"
```

Missing its reference data silently falls back to tick-counting (~54% mean error vs
~1.9% with the matcher) — no crash, just a warning. See step 6 below for how that data
(and every other model weight) gets onto disk.

**6. Model weights** — all of it (`detection`, `ruler`, `sam2`, `segmentation`,
`plantsam`, `samhq`, `sam3`, `ruler_reference`, `regressors`) lives in one place, the
[`BlueSR/HerbaScan_Weights`](https://huggingface.co/BlueSR/HerbaScan_Weights) Hugging
Face repo — `herbascan/io/model_manager.py` already knows how to fetch it, no manual
per-file downloading or placing needed. `huggingface-hub` is a base dependency (already
installed by step 2), so nothing extra to `pip install` either.

Simplest path: just run the pipeline (or the API service) normally — it auto-downloads
whatever weight sets the loaded config actually needs, on first run, with no flag. To
preflight instead (recommended the first time, since the full weight set is ~18GB and
you may not want that starting unattended mid-run):

```bash
herbascan --check-weights              # see what's missing, doesn't download anything
herbascan --download-weights           # fetch everything missing
herbascan --download-weights detection # or restrict to one set (see --check-weights' output for the set names)
```

**7. `.env`** — copy `herbascan/api/.env.example` → `herbascan/api/.env`:

```
HERBASCAN_UPLOAD_DIR=<path to HerBioScan-Segmentation>\data\uploads
HERBASCAN_OUTPUT_DIR=<path to HerBioScan-Segmentation>\data\outputs
PORT=9000
LARAVEL_CALLBACK_URL=http://<your-lan-ip>:8000/api/internal/herbascan/jobs
LARAVEL_CALLBACK_TOKEN=<same value as HERBASCAN_CALLBACK_TOKEN — see §8>
HERBASCAN_API_KEY=<same value as Laravel's HERBASCAN_API_KEY — see §7.5>
```

`HERBASCAN_API_KEY` is only needed for the segmentation-review features in §7.5 (polygon
measuring and re-segmenting). The service fails closed on those endpoints if the key is unset.

The service refuses to start without `HERBASCAN_UPLOAD_DIR`/`HERBASCAN_OUTPUT_DIR` set.
Use your machine's actual LAN IP in `LARAVEL_CALLBACK_URL`, not `localhost` — the phone/QR
upload path needs Laravel reachable off-box (see §11), and Herbascan's callbacks run
through the same `APP_URL`.

**8. Run:**

```powershell
uvicorn herbascan.api.main:app --reload --port 9000
```

> **Memory:** on ≤16GB machines, the shipped `project.batch_size: 50` can get the process
> **silently OOM-killed mid-run — no traceback, no crash message** (same "process just
> disappears" symptom as the TDR issue above, different cause). Lower `batch_size` to 8-12
> in `configs/HerbaScan.yaml`. Don't run this alongside another heavy local model (e.g.
> Ollama for §7.3's LLM step) unless you're confident there's RAM/VRAM headroom for both
> at once — see [`digitisation_pipeline`&#39;s Ollama note](#73-ocr-pipeline-port-8002).

### 7.5 Segmentation review

Herbascan runs once per job without pausing. Afterwards the job's owner (or an admin) can check
and correct what it segmented at `/digitisation/jobs/<job id>/segmentation`; everyone else who is
signed in can look but not change anything. Review is optional: sheets nobody reviewed carry an
`unreviewed` status in the results and the CSV (`/api/digitisation/jobs/<job id>/measurements.csv`).

```
Herbascan run ──► Data/Components/<sheet>.json per sheet ──► Laravel stores every component (queued job)
                                                                   │
      review page: accept │ delete │ redraw outline │ set scale │ edit boxes
                                                                   │
  outline / scale ──► recomputed at once (POST /api/v1/measure for outlines, no call for scale)
  box changes ──► staged ──► "Re-segment" ──► Herbascan POST /api/v1/digitisation/<job>/resegment
                                                   (only the changed boxes, several sheets per call)
                              ──► own callback /api/internal/herbascan/jobs/<job>/resegment ──► merged
```

**Setup — Laravel `.env`:**

```
HERBASCAN_SERVICE_URL=http://127.0.0.1:9000
HERBASCAN_API_KEY=<generate; must match Herbascan's HERBASCAN_API_KEY>
```

**What runs when:**

| Piece | Needs |
| ----- | ----- |
| Storing a finished job's components | `php artisan queue:work` (default queue) |
| Edit an outline | Herbascan up, `HERBASCAN_API_KEY` set |
| Set the scale, accept, delete | Nothing beyond Laravel |
| Re-segment boxes | `php artisan queue:work` (default queue), Herbascan up with a GPU; takes about 2 minutes plus about 30 s a sheet |

Re-segmenting only re-runs the boxes you changed or added; the other components of that sheet are not touched.
A sheet is locked while its re-segmentation runs, and a request that never reports back is shown as failed after
20 minutes plus 2 per sheet so the sheet is not stuck.

**Removed (Phase 5):** the Annotate page's PCD labelling tab, the PCD retraining pipeline (`/admin/pcd-retrain`, the retrain
threshold setting and its hourly check, Herbascan's `/api/v1/pcd/*` endpoints) and the pause-for-box-review mode of a digitisation
job. The migration `2026_10_19_000000_drop_pcd_labelling_and_retraining` writes every PCD image, box and retrain-run row to
`storage/app/pcd-archive/pcd-archive-<timestamp>.zip` (YOLO `images/` + `labels/` per split, the table rows as JSON, a manifest)
**before** it drops anything, and stops with nothing dropped if that archive cannot be completed. It then deletes the archived
image objects from object storage; set `PCD_ARCHIVE_KEEP_S3=true` to keep them, `PCD_ARCHIVE_SKIP_IMAGES=true` to archive the rows
only, or `PCD_ARCHIVE_DIR` to change where the zip goes. Keep the zip: the migration cannot be rolled back.

---

## 8. Security — Microservice Callback Tokens

Internal callback routes (`/api/internal/iqc/jobs`, `/api/internal/colour-correction/jobs`, `/api/internal/ocr/jobs`, and `/api/internal/herbascan/jobs`, which also carries the re-segmentation callback) require a shared-secret bearer token per microservice, or Laravel returns 401 (500 if the env var is missing/empty — treated as misconfigured, never silently accepted).

> `quickstart.ps1` / `dev-quickstart.ps1` do all of this for you: they generate every
> secret (the five below, plus `HERBASCAN_API_KEY`, `OCR_API_KEY` and the Reverb app id/key/secret)
> and write them to every service's `.env`. The manual steps below are only for setups that
> don't use those scripts.

1. **Generate** (run once, keep the output):
   ```powershell
   php artisan tinker --execute="echo implode(PHP_EOL, ['HERBASCAN_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'IQC_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'CC_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'OCR_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'IDENTIFICATION_API_KEY='.bin2hex(random_bytes(32))]);"
   ```
2. **`herbarium_digitisation/.env`**:
   ```
   HERBASCAN_CALLBACK_TOKEN=<generated>
   IQC_CALLBACK_TOKEN=<generated>
   CC_CALLBACK_TOKEN=<generated>
   OCR_CALLBACK_TOKEN=<generated>
   IDENTIFICATION_API_KEY=<generated>
   ```
3. **`image_quality_check/.env`**: `IQC_CALLBACK_TOKEN=<same value>`
4. **`colour_correction/.env`**: `CC_CALLBACK_TOKEN=<same value>`
5. **`digitisation_pipeline/.env`**: `OCR_CALLBACK_TOKEN=<same value>`
6. **Herbascan `.env`**: `HERBASCAN_CALLBACK_TOKEN=<same value>`
7. **`ai_service_identification/.env`**: `IDENTIFICATION_API_KEY=<same value>`

AI identification is synchronous (no callback), so its key guards the opposite direction: Laravel sends it as `X-Service-Token` on `/predict` and `/heatmap`, and the service returns 401 without it (`/health` stays open). Empty on both sides = check disabled with a startup warning; `SERVICE_AUTH_REQUIRED=true` makes the service refuse to start without a key.

---

## 9. Species Distribution Models (SDM)

The `/species-distribution` page, specimen-detail map inset, and `/map` range-overlay toggle display suitability rasters produced offline by `sdm_pipeline/` (a separate R pipeline — never talks to Laravel directly). A Laravel command publishes a finished run's outputs into the app.

`sdm_pipeline/outputs/` (~200MB+) is **not committed** — generated data. `python fetch_models.py --sdm` downloads it from the HF repo (~14.7 GB, a plain directory tree — no zip) into `sdm_pipeline/outputs/`. It also fetches `sdm_pipeline/data/env/predictors_full.tif` (1.82 GB), used only for step 5.

1. **Get the outputs** from a teammate, place as a sibling of `herbarium_digitisation/`:

   ```
   HerBioScan_website/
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
4. **Shrink the rasters for the web** (one-time per `outputs/` folder; skippable — site still works, just ~20s/species instead of ~1s). The pipeline's `.tif` rasters are full model-resolution (20-48MB, far more detail than the map can show); `scripts/export_web_rasters.py` writes a ~35-40x smaller compressed copy that `sdm:publish` prefers automatically. Details: [`sdm_pipeline/README.md`](sdm_pipeline/README.md#web-optimized-raster-export-run-after-this-pipeline-not-part-of-it).

   ```bash
   cd sdm_pipeline
   py -m venv .venv
   ./.venv/Scripts/python.exe -m pip install -r requirements.txt
   ./.venv/Scripts/python.exe scripts/export_web_rasters.py
   cd ../herbarium_digitisation
   ```

   Separately, the map-click "Environmental Conditions" feature needs its own precomputed lookup grid (`scripts/export_env_lookup.py`) built from `data/env/predictors_full.tif` — an early-pipeline file most machines won't have. Skippable like the step above; see [`sdm_pipeline/README.md`](sdm_pipeline/README.md#environmental-conditions-lookup-export-needs-dataenv-not-just-outputs) if you have that file.
5. **Publish**:

   ```bash
   php artisan sdm:publish --dry-run   # preview: all species should be matched
   php artisan sdm:publish             # uploads .tif rasters + writes species_distribution_models rows
   php artisan sdm:publish --force     # re-upload files that already exist (e.g. after a pipeline rerun)
   ```

   Docker: run it in the `app` container, e.g. `docker compose exec app php artisan sdm:publish` (`sdm_pipeline/outputs` is bind-mounted read-only). Publishing **copies** ~13.7 GB of rasters to `SDM_OUTPUTS_DISK`: `local` writes `storage/app/private/sdm` on the host, `s3` writes into SeaweedFS (inside Docker's virtual disk, which grows but never shrinks on its own). Both serve signed URLs (`Storage::disk('local')->temporaryUrl()` checked; see `sdm_pipeline/SETUP.md`). After editing `.env`, run `docker compose up -d` to recreate the containers. Once published, the app no longer reads `sdm_pipeline/outputs/`.
5. **Map-click environmental lookup** (optional). Clicking the map shows nine climate and soil values for that point, read from a precomputed grid `outputs/env_lookup/` that is **not** in the downloaded outputs. Until it is published, clicks return "Environmental data is not published yet"; nothing else is affected.

   ```bash
   python fetch_models.py --sdm        # also fetches sdm_pipeline/data/env/predictors_full.tif (~1.8 GB)
   cd sdm_pipeline
   py -m venv .venv
   ./.venv/Scripts/python.exe -m pip install -r requirements.txt   # rasterio, numpy
   ./.venv/Scripts/python.exe scripts/export_env_lookup.py          # writes outputs/env_lookup/
   cd ../herbarium_digitisation && php artisan sdm:publish          # uploads it; published rasters are skipped
   ```

   The raster is only needed to generate the grid and can be deleted after publishing. The app caches the downloaded grid in `storage/app/sdm-env-lookup/` indefinitely; delete that folder after re-publishing a changed grid.
6. **View**: `/species-distribution` (switch Continuous / Binary TSS / Binary ROC / Uncertainty), the map inset on a specimen detail page, and the overlay toggle on `/map`.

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

Logged in on desktop — the "Upload from phone" button (`/digitalisation`) needs an authenticated session to mint the link.

Phone on the same Wi-Fi/LAN. Find the machine's LAN IP with `ipconfig`, set `APP_URL` in `.env` to it (not `localhost`) — e.g. `APP_URL=http://192.168.x.x:8000`.

Windows Firewall must allow inbound TCP 8000 (and 5173 for Vite if loading the desktop page over LAN too). Elevated PowerShell:

```powershell
New-NetFirewallRule -DisplayName "Laravel Dev Server (8000)" -Direction Inbound -Protocol TCP -LocalPort 8000 -Action Allow -Profile Private
```

On a mobile hotspot, the Wi-Fi profile may show as `Public`, silently dropping inbound connections even with the firewall rule and `--host 0.0.0.0` correct. Fix (elevated PowerShell):

```powershell
Get-NetConnectionProfile
Set-NetConnectionProfile -InterfaceAlias 'Wi-Fi 2' -NetworkCategory Private
```

(replace

`'Wi-Fi 2'` with your actual `InterfaceAlias`)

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

| Setting  | Local                       | Docker       |
| -------- | --------------------------- | ------------ |
| Host     | 127.0.0.1                   | 127.0.0.1    |
| Port     | 5432                        | 5433         |
| Database | herbarium_db                | herbarium_db |
| Username | postgres                    | postgres     |
| Password | *(your install password)* | secret       |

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

### End-to-End Tests (Playwright)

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

## 17. PDF Label Generation

`/labels` (sidebar: Sheet Digitisation) generates a print-ready herbarium specimen label PDF, filled client-side with `pdf-lib` — no server-side PDF dependency.

**Two modes:**
- **Existing Specimen** — pick a sheet via a search dialog; its fields load from `GET /api/labels/sheets/{sheet}` (read-only, does not touch `ocr_annotations`).
- **Manual Entry** — fill the same field set for a specimen that isn't digitised yet.

Both modes share one field form (reuses the manual-annotation field list, minus `genus`/`region`/`country`, which this label template has no place for) plus two label-only fields, `habitat` and `notes`, mapped from `herbarium_sheets.habitat`/`.plant_description`. `locality`+`coordinates` and `habitat`+`elevation` are kept as separate editable fields but print combined (`"{locality}, {coordinates}"`, `"{habitat}, {elevation}"`) since the template has one printed line each.

A live preview (debounced ~400ms after the last edit) re-renders in an embedded viewer next to the form, so edits are visible before downloading. Size is selectable (A6, 4×6in postcard, or custom mm/in) — remember to print at **Actual Size / 100%, no scaling**, since most PDF viewers default to "fit to page," which overrides the exact physical size.

**Template asset:** `public/templates/herbarium_label_template.pdf` (small, committed to the repo — not excluded like the SDM outputs/herbarium images). Field coordinates are hand-measured against this file's native page size in `resources/js/lib/pdf/labelTemplateCoordinates.ts`; if the file is ever replaced, re-measure coordinates against the new layout. If the template is missing, the page shows an alert and disables the download button rather than failing silently.

**History:** every download is logged (best-effort, non-blocking) to a `label_generations` table via `POST /api/labels/history` — who generated it, when, which specimen (or "Manual entry"), and the output size. Viewable team-wide (not per-user) under the **History** tab on the same page, via `GET /api/labels/history`. Requires the migration:

```bash
php artisan migrate   # creates label_generations
```

---

## Docker Website Setup

**Prerequisites**

In addition to standard system requirements, ensure the following services are running on your host machine before starting the application:

- `PostgreSQL:` Running and reachable on host port `5433` (either via Docker or local installation).
- `SeaweedFS:` Running natively on the host per the SeaweedFS setup (e.g., `weed.exe ... -s3.port=8333`). The container routes to it via `host.docker.internal:8333`.

**Environment Configuration**

`docker-compose.app.yml` automatically loads your existing `.env` file via `env_file`. Container-specific overrides are applied internally within the compose file's `environment:` block — **`.env` is shared and never needs to be edited specifically for Docker**.

**Start / Rebuild Application**

Builds and runs the application in the container:

```bash
cd herbarium_digitisation
docker compose -f docker-compose.app.yml up --build -d
```

Open your browser and navigate to:

`http://localhost:8000`

**View Logs**

To stream real-time application logs:

```bash
docker compose -f docker-compose.app.yml logs -f app
```

**Stop Application**

To stop and remove the running containers:

```bash
docker compose -f docker-compose.app.yml down
```

---

## Sharing the Docker site over Tailscale (HTTPS)

Lets other devices on your tailnet browse the site and submit jobs. Tailscale already encrypts the traffic; HTTPS adds a valid certificate, no "Not secure" label, and browser features that need a secure context. `tailscale serve` is tailnet-only (never use `funnel`, which is public).

**1. One-time, in the Tailscale admin console:** DNS → enable **HTTPS Certificates**. Your machine then has a name like `<machine>.<tailnet>.ts.net` (`tailscale status --json`, field `Self.DNSName`).

**2. Publish three HTTPS ports** (Serve only offers 443, 8443 and 10000). Run once; they persist across restarts:

```powershell
tailscale serve --bg --https=443   http://127.0.0.1:8000   # website
tailscale serve --bg --https=8443  http://127.0.0.1:8333   # SeaweedFS: signed image links
tailscale serve --bg --https=10000 http://127.0.0.1:8080   # Reverb: live job updates (wss)
tailscale serve status
```

**3. Point the app at the name** (all gitignored, per machine):

- `herbarium_digitisation/.env`: `APP_URL=https://<machine>.<tailnet>.ts.net` and `TRUSTED_PROXIES=*` (opt-in: lets Laravel follow the proxy's `X-Forwarded-Proto`; unset = nothing trusted)
- root `.env`:
  ```
  AWS_PUBLIC_ENDPOINT=https://<machine>.<tailnet>.ts.net:8443
  VITE_REVERB_HOST=<machine>.<tailnet>.ts.net
  VITE_REVERB_PORT=10000
  VITE_REVERB_SCHEME=https
  ```

**4. Rebuild and recreate.** The `VITE_REVERB_*` values are baked into the frontend at build time, so a rebuild is required:

```powershell
docker compose build app
docker compose --profile id --profile dig --profile herbascan up -d
```

Open `https://<machine>.<tailnet>.ts.net`. With `TRUSTED_PROXIES` set (`trustProxies` in `bootstrap/app.php`), links and cookies follow the proxy's https scheme; HTTPS is not forced.

**Notes**

- The plain-HTTP address (`http://<tailscale-ip>:8000`) keeps answering, but its image links and WebSocket use the `.ts.net` name too. Devices need Tailscale DNS (MagicDNS) on, or images and live updates break on both routes. One build bakes in one address.
- To go back: restore the old `.env` values, `tailscale serve reset`, `docker compose build app`, `docker compose up -d`. Unset `VITE_REVERB_HOST/PORT/SCHEME` fall back to the page's hostname, 8080 and http.
- **Restrict access (ACL)** since the PC is shared. Replace the default allow-all grant in Access controls so other users can only reach those three ports (the Docker ports 8001, 8002, 9000–9002 and Windows ports such as 3389/445 stay closed):
  ```jsonc
  "grants": [
    { "src": ["you@example.com"],       "dst": ["you@example.com"], "ip": ["*"] },
    { "src": ["group:demo-users"],      "dst": ["you@example.com"], "ip": ["tcp:443", "tcp:8443", "tcp:10000"] }
  ]
  ```
  Add `tests` that check the demo users reach 443 and are denied 3389, then save. The ACL does not cover people on your Wi-Fi/LAN, because Docker publishes its ports on all interfaces; use a Windows Firewall rule for that.
- Demo users also need an app login. Do not leave a weak shared password (the seeded `test@example.com`) on a shared machine.

---

## Redis (optional — cache/session/queue)

Applies to the root `docker-compose.yml` (not `docker-compose.app.yml`, the legacy app-only file used in [Docker Website Setup](#docker-website-setup) above). Off by default: `CACHE_STORE`/`SESSION_DRIVER`/`QUEUE_CONNECTION` in `herbarium_digitisation/.env.example` all default to `database` (Postgres), and the `redis` service won't start on a plain `docker compose up`. Nobody has to install or run anything to keep today's behaviour.

**Why it exists:** those three subsystems all default to Postgres, which means every cached signed image URL, every session read/write, and every queued job poll is a query against the same database the app's actual data lives in. Redis is a drop-in alternative for all three — same Laravel config keys, zero application code changes — that takes that load off Postgres and (for cache/session) evicts expired data natively instead of needing a cleanup job.

**1. Start the container** (standalone — doesn't need `--profile id/dig/herbascan`, and they don't need it either):
```bash
docker compose --profile redis up -d redis
```

**2. Install the Redis client** (one-time, per machine):
```bash
cd herbarium_digitisation
composer require predis/predis
```
`predis/predis` is a pure-PHP Redis client — no PHP extension to compile, no Dockerfile/image rebuild. `REDIS_CLIENT=predis` in `.env` tells Laravel to use it instead of the `phpredis` extension (which isn't installed here).

**3. Point the app at it.** `herbarium_digitisation/.env` already has `REDIS_HOST`/`REDIS_PORT`/`REDIS_CLIENT=predis` filled in (works whether Laravel runs natively via XAMPP, reaching the container's published port at `127.0.0.1:6379`, or inside Docker, where `x-laravel-app` overrides the host to the `redis` service name — same split as `DB_HOST`). Flip any/all of these to `redis`, independently of each other:
```
SESSION_DRIVER=redis
CACHE_STORE=redis
QUEUE_CONNECTION=redis
```

**4. Restart** whatever's serving the app (`php artisan serve`, or the Docker `app`/`queue-*` containers) so the new `.env` values are read.

**Notes**
- Flipping `SESSION_DRIVER` logs out everyone currently signed in on that environment (old sessions live in Postgres, Redis starts empty) — harmless for local dev, a one-time inconvenience.
- Flipping a driver to `redis` without the container actually running fails every request that touches it — start the container first.
- Staying on `database` for any of the three is fully supported long-term, not just "not migrated yet": a scheduled `php artisan cache:prune-expired` command (see `routes/console.php`) keeps the Postgres `cache`/`cache_locks` tables from growing unbounded, since that driver doesn't expire rows on its own the way Redis does.

**Testing whether Redis actually helped:** `php artisan serve` can't show this — on native Windows its multi-worker mode (`PHP_CLI_SERVER_WORKERS`) is a silent no-op (no `pcntl`/`fork()` on Windows), so it only ever serves one request at a time regardless of cache backend, and any benchmark through it just measures that queuing, not Redis. Serve through the existing Apache vhost instead (`C:/xampp/apache/conf/extra/httpd-vhosts.conf`, already points at `herbarium.local` / `herbarium_digitisation.test` → this app's `public/`) — Apache's Windows MPM uses real threads, so it actually serves requests in parallel:

```powershell
# one-time: start Apache from XAMPP Control Panel if it isn't running

# benchmark a cache-heavy page (signs a URL per row) with CACHE_STORE=database, then again with =redis - compare the two
C:\xampp\apache\bin\ab.exe -n 100 -c 10 -C "herbascan-session=<cookie value, from your browser's devtools after logging in>" http://herbarium_digitisation.test/labels
```

Compare `Requests per second` and `Time per request` between the two runs — that's the real answer, not a guess.

---

## Full docs index

- [`sdm_pipeline/README.md`](sdm_pipeline/README.md) — SDM pipeline methodology, verification checklist, known limitations (long-form science reference, not setup steps).
- [`herbarium_digitisation/tests/e2e/E2E_README.md`](herbarium_digitisation/tests/e2e/E2E_README.md) — Playwright e2e suite: seeded accounts, conventions, known app bugs, gotchas.
- [`herbarium_digitisation/database/README.md`](herbarium_digitisation/database/README.md) — full migration history detail.
- [`colour_correction/INTEGRATION_PLAN.md`](colour_correction/INTEGRATION_PLAN.md) — CC service design/integration notes, what's still open.
- [`digitisation_pipeline/rag-implemented.md`](digitisation_pipeline/rag-implemented.md) — why NER was dropped for RAG-guided LLM extraction, GLM-OCR pipeline notes (now the sole engine), LLM model selection history.
- [`ai_service_identification/README.md`](ai_service_identification/README.md) — Docker image tags, `docker-compose` GPU override, environment variable reference.
