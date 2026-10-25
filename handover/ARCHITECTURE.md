# Architecture — Docker Compose Stack

Reference doc for the full containerised stack defined in the root
[`docker-compose.yml`](../docker-compose.yml). Where [`DEPLOYMENT_HANDBOOK.md`](DEPLOYMENT_HANDBOOK.md)
is a chronological log of what was done/found/fixed, this doc is a
point-in-time map of what each service *is*, what it talks to, and why it's
built the way it is. If the two ever disagree, trust the actual compose file
over either document's prose.

## System overview

```
                         ┌─────────────────────────────────────────┐
                         │              herbarium network            │
                         │              (Docker bridge)               │
                         │                                           │
  Browser ──:8000──────▶ │  app ──┬──▶ pgsql (DB)                    │
  Browser ──:8080(ws)──▶ │ reverb │                                   │
                         │        ├──▶ seaweedfs (S3 object storage)  │
                         │        │                                   │
                         │        ├──▶ iqc        (image quality)     │
                         │        ├──▶ cc         (colour correction) │
                         │        ├──▶ ai-identification (species ID) │
                         │        └──▶ digitisation-pipeline (OCR)    │
                         │                            │               │
                         │                            ▼               │
                         │                         ollama (LLM)       │
                         │                                           │
                         │  queue-default / queue-identification /   │
                         │  scheduler — background workers, same     │
                         │  image as `app`, no inbound traffic        │
                         └─────────────────────────────────────────┘
```

Everything in the diagram is one Docker Compose project on one Docker
engine/host, joined to a single bridge network called `herbarium`, so
services address each other by **service name** (`http://seaweedfs:8333`,
`http://pgsql:5432`, etc.) rather than IP or `localhost`. Only `app`,
`reverb`, `seaweedfs` (both its ports), the three Python microservices, and
`digitisation-pipeline` publish ports to the host; everything else
(`pgsql`, the queue workers, `scheduler`, `migrate`) is internal-only.

## Shared building blocks

### Network: `herbarium`

```yaml
networks:
  herbarium:
    driver: bridge
```

One flat bridge network. Every service in the file is attached to it. This
is *host-local* — it does not span machines; two teammates each running
`docker compose up` get two independent networks and cannot resolve each
other's containers by service name (see "Cross-machine networking" in the
handbook for how inter-machine calls are actually wired, via LAN IP + the
`update-ip.ps1` pattern, independent of this network).

### Named volumes

| Volume | Used by | Holds | Growth |
| --- | --- | --- | --- |
| `herbarium-pgdata` | `pgsql` | Postgres data directory | Bounded by DB size (demo seed ≈ low hundreds of MB) |
| `seaweed-data` | `seaweedfs` | All object storage: specimen images, thumbnails, field photos | **Unbounded** — this is the one to watch/partition on a real server disk |
| `ollama-data` | `ollama` | `/root/.ollama` — model blobs + the HF-staged GGUF/Modelfile | ~4.7GB once the LLM is fetched, then stable |
| `cc-torch-cache` | `cc` | `~/.cache/torch/hub` — the cloned `ultralytics/yolov5` hub repo | Small, stable after first boot |

All four use the default `local` driver, i.e. plain directories under
Docker's own data root (`/var/lib/docker/volumes/<project>_<name>/_data` —
inside Docker Desktop's WSL2 VM on Windows, not a path you can browse from
Windows Explorer directly). None of these overlap with any native/local
install of the same software — see "Local vs Docker data" below.

### `x-laravel-app` anchor

```yaml
x-laravel-app: &laravel-app
  build: { context: ./herbarium_digitisation, dockerfile: docker/app/Dockerfile }
  env_file: [./herbarium_digitisation/.env]
  environment:
    DB_HOST: pgsql
    DB_PORT: '5432'
    AWS_ENDPOINT: http://seaweedfs:8333
    SEAWEED_FILER_URL: http://seaweedfs:8888
    IQC_SERVICE_URL: http://iqc:9001
    IDENTIFICATION_API_URL: http://ai-identification:8001
    CC_SERVICE_URL: http://cc:9002
  volumes:
    - ./herbarium_digitisation/storage/app:/var/www/html/storage/app
    - ./herbarium_digitisation/uploads:/var/www/html/uploads
  networks: [herbarium]
  depends_on:
    migrate: { condition: service_completed_successfully }
```

Six services (`migrate`, `app`, `queue-default`, `queue-identification`,
`reverb`, `scheduler`) all `<<: *laravel-app` this block, so they share one
build, one `.env`, and one set of service-name URL overrides — only
`command:`/`ports:`/`depends_on:` differ per service. **Consequence:**
Compose tags each service's resulting image separately even though the
`build:` block is identical, so a Dockerfile change needs
`docker compose build migrate app queue-default queue-identification reverb scheduler`
(all six by name) or some of them silently keep running the stale image.

The `*_SERVICE_URL`/`AWS_ENDPOINT`/`DB_HOST` overrides exist because the real
`herbarium_digitisation/.env` still has native-dev values (a teammate's LAN
IP, `localhost`, etc. — see `update-ip.ps1`); the `environment:` block here
takes precedence over `env_file:` and repoints everything at the in-network
service names instead, without having to edit `.env` itself.

The bind mounts (not named volumes) are deliberate: `storage/app` already
held ~2.1GB of real, DB-linked specimen images on disk before the project
moved to SeaweedFS, and `uploads/` is live user-upload staging. A named
volume would start empty and hide that pre-existing data.

---

## Services

### `pgsql` — PostgreSQL database

```yaml
image: postgres:17-alpine
environment:
  POSTGRES_DB: herbarium_db
  POSTGRES_USER: postgres
  POSTGRES_PASSWORD: postgrespassword123
volumes: [herbarium-pgdata:/var/lib/postgresql/data]
healthcheck: pg_isready -q -d herbarium_db -U postgres
```

- **Role**: single relational datastore for the whole Laravel app (users,
  herbarium sheets, identifications, species taxonomy, etc.).
- **Networking**: `herbarium` network only — **no `ports:` mapping at all**,
  so it is not reachable from the host or from `localhost`, only from other
  containers via `pgsql:5432`. This is intentional: it guarantees zero
  collision with a native Postgres Windows service (default port 5432) or
  the separate dev-only Postgres compose files elsewhere in the repo (see
  "Local vs Docker data").
- **Credentials caveat**: Postgres' own entrypoint only recognises
  `POSTGRES_*` env var names, so these three values are hardcoded here
  rather than pulled from `herbarium_digitisation/.env` via `env_file:` —
  they must be kept in sync with `DB_DATABASE`/`DB_USERNAME`/`DB_PASSWORD`
  in that `.env` by hand.
- **Healthcheck** gates everything downstream: `migrate` waits on
  `condition: service_healthy` before running a single migration.
- **Data location**: `herbarium-pgdata` volume — wiped only by
  `docker volume rm cos40005_computing_technology_project_a_herbarium-pgdata`
  (used deliberately once, to fix a double-seed — see handbook).

### `migrate` — one-shot migration/seed runner

```yaml
<<: *laravel-app
command: [sh, -c, "php artisan migrate --force; if SEED_DATA=true: storage:migrate-to-s3 + db:seed + both thumbnail commands"]
depends_on: { pgsql: { condition: service_healthy } }
restart: 'no'
```

- **Role**: runs schema migrations, then exits. Everything else that needs
  the schema (`app`, both queue workers, `reverb`, `scheduler`) declares
  `depends_on: migrate: condition: service_completed_successfully` via the
  shared anchor, so nothing races the database on first boot.
- **`SEED_DATA=true` gate**: first-time-only setup (demo accounts, herbarium
  sheets, field photos, images, thumbnails) is bundled into this one flag
  instead of several manual steps. **Must be omitted on every run after the
  first** — `db:seed` is not idempotent (several seeders use plain
  `insert()`, and `UsersSeeder` adds 2 more random users every call), so
  re-running it duplicates demo data. See the handbook's "Recovering from a
  partial `SEED_DATA=true` run" section for the cleanup procedure if this
  happens.
- **`restart: 'no'`**: explicitly does not restart — it's meant to run once
  and exit 0; a crash-looping one-shot container would be a bug, not
  self-healing behaviour.
- **Entrypoint** (shared with all six Laravel services, `docker/app/entrypoint.sh`):
  blocks on `pg_isready` against `pgsql:5432` before doing anything else,
  then runs `php artisan storage:link --force` (per-container filesystem
  symlink — can't be done once on `migrate`'s behalf, since each container
  has its own filesystem), then `exec`s the service's actual `command:`.

### `app` — Laravel HTTP server

```yaml
<<: *laravel-app
ports: ['8000:8000']
restart: unless-stopped
```

- **Role**: serves the web app. Runs `php -S 0.0.0.0:8000 -t public
  docker/app/router.php` (PHP's built-in server, not nginx/Apache — fine for
  this stack's scale).
- **Build** ([`herbarium_digitisation/docker/app/Dockerfile`](../herbarium_digitisation/docker/app/Dockerfile)):
  two-stage.
  - Stage `frontend` (`php:8.2.35-cli` + Node 20): `composer install --no-dev`,
    `npm ci`, `npm run build`. Exists only to produce `vendor/` and
    `public/build/`, then discarded.
  - Final stage (`php:8.2.35-cli`): copies app source + `vendor/` + `public/build`
    from the frontend stage, installs runtime PHP extensions (`pdo`,
    `pdo_pgsql`, **`pgsql`** — the native extension, not just PDO, needed by
    `GeonamesSeeder`'s raw `pg_copy_from` bulk import — `zip`, `gd` with
    `--with-jpeg` configured in, `mbstring`, `pcntl` — needed by Reverb's
    `SIGINT`/`SIGTERM` handling), then regenerates
    `bootstrap/cache/packages.php`/`services.php` via
    `php artisan package:discover` (the host's cached versions reference
    dev-only packages like Boost that `--no-dev` deliberately excludes).
  - No `git`/`curl`/composer binary in the final image — nothing at runtime
    shells out to them.
- **Image size**: ~2.27GB (down from an initial 9.08GB — see handbook for
  the full breakdown: `.dockerignore`'ing `uploads/`+`storage/app` was the
  single biggest win).
- **Env overrides** come from the shared anchor (see above) — talks to
  `pgsql`, `seaweedfs`, `iqc`, `cc`, `ai-identification` all by service name.

### `queue-default` / `queue-identification` — background workers

```yaml
queue-default: { <<: *laravel-app, command: [php, artisan, queue:work, --queue=iqc,cc,default] }
queue-identification: { <<: *laravel-app, command: [php, artisan, queue:work, identification_database, --queue=identification] }
```

- **Role**: process Laravel's queued jobs. Split into two workers because
  `queue-identification` points at a **separate queue connection**
  (`identification_database`) from the other three queues — species
  identification jobs are isolated from IQC/colour-correction/default work
  so a slow identification call can't starve the others.
- No ports, no HTTP surface — same image/env as `app`, just a different
  `command:`. Same Dockerfile, same rebuild-all-six caveat applies.

### `reverb` — WebSocket server

```yaml
<<: *laravel-app
command: [php, artisan, reverb:start]
ports: ['8080:8080']
restart: unless-stopped
```

- **Role**: Laravel Reverb, the first-party WebSocket server — real-time
  push to the browser (e.g. live job-progress updates).
- **Port 8080** is the one most likely to collide with something else on a
  dev machine (anything else using 8080, e.g. Spark, Tomcat, other local
  tooling) — it's just a convention, not fixed by SeaweedFS/Postgres/anything
  else in this stack. Remap the host side (`'8081:8080'`) if needed; the
  container-internal port can stay 8080.
- **Needed `pcntl`** specifically added to the final Docker stage (not the
  frontend stage, which never runs `reverb:start`) because Reverb uses
  `SIGINT`/`SIGTERM` constants for graceful shutdown that don't exist
  without that extension.
- **Known cosmetic gap**: the in-app "Service Status" dashboard
  (`ServiceStatusController.php`) checks Reverb via `fsockopen` against
  `REVERB_HOST`, which is the *host's* LAN IP — a container can't hairpin
  back to its own host's external IP that way on Docker Desktop, so this
  check shows "offline" even when Reverb is genuinely fine. Not a real
  outage; not fixed (would need a container-aware override added to that
  controller).

### `scheduler` — cron-equivalent

```yaml
<<: *laravel-app
command: [php, artisan, schedule:work]
restart: unless-stopped
```

- **Role**: runs `schedule:work`, Laravel's in-process alternative to a
  system cron entry calling `schedule:run` every minute — keeps the
  container simple (no cron daemon needed inside it).
- Same image/env as `app`; no ports.

### `seaweedfs` — S3-compatible object storage

```yaml
image: chrislusf/seaweedfs:4.40
user: "0:0"
entrypoint: [/bin/sh, /docker-entrypoint.d/seaweedfs-entrypoint.sh]
env_file: [./herbarium_digitisation/.env]
ports: ['8333:8333', '127.0.0.1:8888:8888']
volumes: [seaweed-data:/data, ./docker/seaweedfs/entrypoint.sh:...:ro]
```

- **Role**: stores every specimen image, field photo, and thumbnail the app
  handles. The app talks to it exclusively over the **S3 API, port 8333**
  (`AWS_ENDPOINT=http://seaweedfs:8333` in the shared anchor); port **8888**
  is SeaweedFS's own native filer HTTP API/UI, not something the app calls
  directly — both ports are served by the same one process/container
  either way. The filer has no authentication, so 8888 is published on
  `127.0.0.1` only; 8333 stays LAN-reachable because browsers fetch
  presigned URLs from it directly.
- **Custom entrypoint** ([`docker/seaweedfs/entrypoint.sh`](../docker/seaweedfs/entrypoint.sh)),
  three jobs:
  1. Writes `/etc/seaweedfs/s3.json` at boot from `AWS_ACCESS_KEY_ID`/
     `AWS_SECRET_ACCESS_KEY` in `.env` — so nothing secret is committed to
     git, and the identity (`name: herbarium`, `Admin/Read/Write` actions)
     is generated fresh each start.
  2. Sets `WEED_S3_SSE_KEK_PASSPHRASE` (defaulting to the same secret key) —
     newer SeaweedFS releases always try to init an internal IAM/STS module
     for the S3 server, and without a signing key for it, IAM fails to load
     *entirely*, rejecting every S3 request, not just STS/AssumeRole flows.
  3. **Bucket bootstrap** (added for first-run convenience): starts
     `weed server` in the background, polls the filer root (`:8888/`) until
     it responds, then `POST`s to `/buckets/${AWS_BUCKET:-herbarium}/`.
     SeaweedFS treats any top-level directory under the filer's `/buckets`
     path as an S3 bucket, so this is just a filer directory-create call —
     no AWS SDK/signing involved. Idempotent (re-POSTing an existing
     directory is a no-op), so it's safe on every container restart, not
     just a true first run. **Without this, a brand-new `seaweed-data`
     volume has no bucket at all and every upload 404s with `NoSuchBucket`.**
- **`user: "0:0"`**: runs as root inside the container — needed for the
  entrypoint to write into `/etc/seaweedfs` and manage `/data` ownership
  freely; not a hardening concern for a local/dev-facing stack like this.
- **Data location**: `seaweed-data` volume. This is the one volume expected
  to grow unboundedly (real specimen images) — see "Hard partitions" in the
  handbook for the recommended `driver_opts: {type: none, o: bind, device: <path>}`
  approach if/when a real server has a separate data disk.
- **Public URL signing caveat** (not this service's concern directly, but
  depends on it): the app hands browsers *presigned* S3 URLs. Inside Docker
  the app signs against `seaweedfs:8333`, which a browser can't resolve — a
  custom disk driver (`PublicSigningS3Adapter`) re-signs for
  `AWS_PUBLIC_ENDPOINT`/`AWS_TEMPORARY_URL` instead, kept outside this
  service entirely (Laravel-side fix, see handbook).

### `ollama` — local LLM server

```yaml
build: ./docker/ollama
entrypoint: [/bin/sh, /docker-entrypoint.d/ollama-entrypoint.sh]
environment: { OLLAMA_MODEL_NAME: qwen2.5:7b-instruct }
volumes: [ollama-data:/root/.ollama, ./docker/ollama/entrypoint.sh:...:ro]
deploy.resources.reservations.devices: [{ driver: nvidia, count: 1, capabilities: [gpu] }]
healthcheck: ollama list
```

- **Role**: serves `qwen2.5:7b-instruct` for `digitisation-pipeline`'s Pass 2
  metadata-extraction step, called over plain REST (`/api/generate`) — no
  Python SDK dependency on the caller's side.
- **Why a dedicated server instead of loading the LLM in-process via
  `transformers`**: deliberate decision (see handbook). Ollama wraps
  `llama.cpp`, which runs the GGUF-quantized 7B model far more VRAM-
  efficiently than `transformers`+`bitsandbytes` would, and the caller's
  static prompt prefix (`app/stages/pass2_llm.py`) is written to lean on
  Ollama's own prefix-cache reuse. Both matter given the 6GB-VRAM squeeze
  with GLM-OCR also resident in `digitisation-pipeline`.
- **Build**: `FROM ollama/ollama:0.32.6` + `apt-get install curl
  ca-certificates` — the official image has neither, and the entrypoint
  needs `curl` to fetch the model straight from Hugging Face.
- **Custom entrypoint** ([`docker/ollama/entrypoint.sh`](../docker/ollama/entrypoint.sh)):
  starts `ollama serve` in the background, waits for it to respond to
  `ollama list`, then — instead of `ollama pull` from the public Ollama
  registry (commented out, left in place with a note, "deal with it
  later") — `curl`s the `Modelfile` + the `.gguf` (~4.68GB) directly from
  `BlueSR/HerbaScan_Weights` on Hugging Face into
  `/root/.ollama/hf-stage/qwen2.5-7b-instruct/` (persisted in `ollama-data`,
  so this only downloads once), then runs `ollama create` from it.
- **Healthcheck** (`ollama list`, `start_period: 300s`) gates
  `digitisation-pipeline`'s `depends_on`, since the first `ollama create`
  copies+hashes the ~4.7GB GGUF locally, which takes a while.
- **GPU**: reserved via `deploy.resources.reservations.devices`, same
  mechanism as `digitisation-pipeline` — see that service for the
  Windows/WSL2 passthrough notes (confirmed working, nothing extra to
  install beyond the regular NVIDIA driver).

### `iqc` — Image Quality Check microservice

```yaml
build: ./image_quality_check
env_file: [./image_quality_check/.env]
ports: ['9001:9001']
restart: unless-stopped
```

- **Role**: FastAPI service the app calls (via `IQC_SERVICE_URL`) to assess
  uploaded specimen image quality before it proceeds further in the
  pipeline.
- **Build**: `python:3.11-slim`, only `libglib2.0-0` as a system dep
  (the one native lib `opencv-python-headless` still `dlopen`s at import
  time even headless). `uvicorn` is the bare package, not `uvicorn[standard]`
  — trimmed because this service has no WebSocket routes and never runs
  `--reload` in-container, so `uvloop`/`httptools`/`websockets`/`watchfiles`
  were pure dead weight.
- **Config**: entirely from `env_file`/compose env vars — no `.env` baked
  into the image.
- **Healthcheck**: hits its own `/health` endpoint, 10s start period (small
  model, fast boot). Image size ~564MB.

### `cc` — Colour Correction microservice

```yaml
build: ./colour_correction
env_file: [./colour_correction/.env]
ports: ['9002:9002']
volumes: [./colour_correction/weights:/app/weights:ro, ./colour_correction/corrected_output:/app/corrected_output, cc-torch-cache:/root/.cache/torch/hub]
restart: unless-stopped
```

- **Role**: FastAPI service the app calls (via `CC_SERVICE_URL`) to
  colour-correct specimen photos using a YOLOv5-based detector.
- **Build**: `python:3.11-slim` + full GUI-capable `opencv-python` (not
  `-headless` — `torch.hub`'s yolov5 loader enforces this exact package
  name by its own `check_requirements()` auto-update at every startup,
  fighting that was abandoned in favour of matching it) + `libgl1`/`libsm6`/
  `libxext6`/`libxrender1`/`libxcb1`/`libgomp1`/`git` (git needed because
  the yolov5 hub loader clones/updates its repo at build time).
- **`torch.hub.load("ultralytics/yolov5", ..., trust_repo=True)`**:
  `trust_repo=True` is required — without it, the loader blocks on an
  interactive y/N "trust this repo?" prompt with no stdin in a container,
  failing with `EOF when reading a line` (health still returns 200 but
  `{"status":"degraded"}` — a silent failure mode worth knowing about if
  `cc` ever looks "up but useless").
- **`torch`/`torchvision` pinned to `+cpu` wheels** via
  `--extra-index-url https://download.pytorch.org/whl/cpu` — an unpinned
  `torch==2.13.0` pulls PyPI's default CUDA-bundled wheel (~3.4GB of dead
  `nvidia-*`/`triton` packages) for what is a CPU-only service.
  `ultralytics==8.4.178` is also pre-pinned to match what the hub repo
  currently expects, so there's no live reinstall at container startup.
- **Volumes**: `weights/` (the real model file, gitignored, not baked into
  the image) mounted read-only; `corrected_output/` for results;
  `cc-torch-cache` persists the cloned yolov5 hub repo across container
  recreation so it isn't re-cloned (needs GitHub access) every restart.
- Image size ~23.02GB (was 9.45GB before the CPU-wheel fix — see handbook;
  the GUI-lib/full-opencv requirement is the main remaining weight).

### `ai-identification` — Species Identification microservice

```yaml
build: { context: ./ai_service_identification, args: { RUNTIME: ${RUNTIME:-cpu} } }
image: ai-service-identification:${RUNTIME:-cpu}
environment: [STAGE_A_THRESHOLD=${STAGE_A_THRESHOLD:-0.7}]
ports: ['8001:8001']
volumes: [${MODELS_DIR:-./ai_service_identification/models}:/app/models:ro]
restart: unless-stopped
```

- **Role**: FastAPI service the app calls (via `IDENTIFICATION_API_URL`) to
  identify plant species from an image, using BioClip2/`open_clip` models in
  a two-stage pipeline (`STAGE_A_THRESHOLD` gates when Stage A's confidence
  is high enough to skip further stages).
- **`RUNTIME` build arg** (`cpu`/`gpu`) selects between
  `docker/requirements-cpu.txt` and `docker/requirements-gpu.txt` at build
  time, baked into the resulting image tag (`ai-service-identification:cpu`
  vs `:gpu`) so both variants can coexist without clobbering each other.
  Same CPU-wheel pitfall as `cc` applied here too (`requirements-cpu.txt`
  was missing the `+cpu` suffix) — fixed and confirmed via `pip list`
  showing zero `nvidia-*`/`triton` packages in the CPU image.
- **Models bind-mounted, not copied**: `${MODELS_DIR}` defaults to
  `./ai_service_identification/models` — 4 files (bioclip2, open_clip,
  class_text_features, stageA weights, ~3.2GB total) kept off the image and
  fetched separately via `util/fetch_models.py` (see handbook).
- **Networking history**: originally lived in its own standalone
  `docker-compose.yml`/network; moved into the root compose file onto the
  shared `herbarium` network so `app` could reach it by service name.
- Image size ~2.32GB (models excluded). Healthcheck hits `/health`, 120s
  start period (model load is the slow part).

### `digitisation-pipeline` — GLM-OCR + extraction microservice

```yaml
build: { context: ./digitisation_pipeline, provenance: false, sbom: false }
env_file: [./digitisation_pipeline/.env]
environment: { LLM_URL: http://ollama:11434/api/generate, OCR_CALLBACK_URL: http://app:8000/api/internal/ocr/jobs }
ports: ['8002:8002']
volumes: [${DIGITISATION_MODELS_DIR:-./digitisation_pipeline/models}:/app/models:ro]
deploy.resources.reservations.devices: [{ driver: nvidia, count: 1, capabilities: [gpu] }]
depends_on: { ollama: { condition: service_healthy }, app: { condition: service_started } }
```

- **Role**: FastAPI service running GLM-OCR (loaded in-process, 4-bit
  bnb-quantized + a LoRA adapter — see `app/models.py`) to extract text from
  specimen label photos, then a two-pass taxonomy classifier
  (`app/stages/multistage.py`): Pass 1 is regex + fuzzy taxonomy matching
  (`rapidfuzz`, **no LLM**), Pass 2 is a single LLM call (via `ollama`,
  `LLM_URL`) doing extraction + validation together, guided by a Chroma
  vector index (`categorization_guide_db`, baked at image build time from
  committed YAML — deterministic, no runtime network dependency on the
  embedding model downloading).
- **GPU is not optional**: `load_glm()` only applies 4-bit quantization
  `if gpu` — without CUDA it silently falls back to full-precision CPU
  loading, which the project's own docs warn will "freeze the machine."
  Confirmed not a viable size/cost-reduction lever.
- **Base image is `python:3.11-slim`, not `nvidia/cuda`**: `torch==2.5.1+cu121`
  (via `--extra-index-url` from `download.pytorch.org`) drags in its own
  CUDA runtime as separate `nvidia-*-cu12` pip packages, so no system CUDA
  toolkit install is needed in the image itself — GPU passthrough is
  handled entirely at the Docker Desktop/WSL2 level (same mechanism
  `ollama` relies on).
- **`provenance: false` / `sbom: false`**: without these, BuildKit attaches
  a provenance/attestation manifest that makes `docker images`/
  `docker system df` report a wildly inflated size (~11.2GB seen) for this
  image vs the real ~3.82GB (confirmed via `docker inspect --format
  '{{.Size}}'` / `docker save | wc -c`). **Note**: this flag did *not* fully
  suppress the issue in testing — the attestation manifest still gets
  exported and `docker images` still shows the inflated number. Treat
  `docker inspect`, not `docker images`, as the source of truth for this
  image's real size.
- **Cache-stripping in the same `RUN` layer** as `pip install` (not a later
  layer — Docker layers are append-only, so deleting in a later step would
  hide files from the final filesystem without actually shrinking the
  image): removes `__pycache__`, `tests`/`test` dirs, `*.pyc` from
  `site-packages`. Modest saving (~80MB) since the real weight is the CUDA
  libs themselves, not cache/test files.
- **`depends_on: app: condition: service_started`** (not
  `service_healthy` — `app` has no healthcheck defined) — this service
  calls back into `app` via `OCR_CALLBACK_URL` once OCR jobs complete, so it
  needs `app` to at least be up first.
- Models bind-mounted same as `ai-identification` (`models/` ~2.1GB kept off
  the image); `weights/best_text_detection.pt` is small and committed to
  git, so it's baked in directly via `COPY`.

---

## Local vs Docker data — nothing is shared

Every stateful service in this stack (`pgsql`, `seaweedfs`) also has a
native/local counterpart used for day-to-day dev (`start-dev.ps1`: a native
Postgres Windows service on port 5432, and `weed.exe` run from
`C:\seaweedfs` on ports 8333/8888). The Docker versions are **fully
separate copies**, not shared storage:

| | Native/local | Docker |
| --- | --- | --- |
| Postgres data | Windows Postgres service's own data dir (e.g. `C:\Program Files\PostgreSQL\<ver>\data`) | `herbarium-pgdata` volume, inside Docker's internal VM — not a `C:\` path |
| SeaweedFS data | `C:\seaweedfs\data` (or `-SeaweedPath`) | `seaweed-data` volume, same internal-VM caveat |
| Host port exposure | Postgres 5432, SeaweedFS 8333/8888 | Postgres: **none** (internal only); SeaweedFS: 8333/8888 — same ports as native, so **don't run both at once**, they'll conflict |

A fresh `seaweed-data`/`herbarium-pgdata` volume starts completely empty —
the bucket-bootstrap step in `seaweedfs`'s entrypoint and the `migrate`
service's schema/seed steps exist specifically to get an empty Docker
volume to a usable state without touching, copying from, or depending on
whatever already exists natively. There is no automatic sync in either
direction; moving data between the two modes (e.g. `pg_dump`/`pg_restore`,
or copying files into the bucket) is always a deliberate, manual step.

There are also two other, smaller Postgres setups elsewhere in the repo
(`herbarium_digitisation/docker/postgres/docker-compose.yml`, host port
5433; `herbarium_digitisation/docker-compose.app.yml`, a bind-mount-based
Laravel-only dev compose) — both pre-date the root `docker-compose.yml` and
are now superseded by it for full-stack use, but intentionally left in
place (not deleted) for anyone still using them for quick bind-mounted
Laravel-only dev.

## Known documentation drift

`DEPLOYMENT_HANDBOOK.md`'s "SeaweedFS bucket and `.env` prerequisites"
section describes bucket creation as happening via a separate one-shot
`seaweed-init` service that `migrate` waits on. **That service does not
exist in the current `docker-compose.yml`.** The bucket is instead created
by `seaweedfs`'s own entrypoint script directly (see that service's section
above) — simpler, no extra one-shot container or `depends_on` edge needed.
Treat this doc and the actual compose file as current; the handbook's
`seaweed-init` reference is stale.
