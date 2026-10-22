# Deployment Handbook

Handover notes for the Dockerisation effort. Goal: containerise every service for a foolproof client-PC setup, starting from a native (`start-dev.ps1`) dev environment spread across teammates' machines by LAN IP.

## What we did

### Containerised and running (under root `docker-compose.yml`, shared `herbarium` network)

ServicePortImage sizeStatus`cc` (colour_correction)90023.02GB (was 9.45GB)healthy, detector loads cleanly`iqc` (image_quality_check)9001564MB (was 593MB)healthy`ai-identification` (ai_service_identification)80012.32GB, models bind-mounted (3.3GB stays off the image)healthy, CPU fallback (works, no GPU wired yet)

### Bugs found and fixed along the way

- **`cc`**: `torch==2.13.0` with no index pin pulled PyPI's default CUDA-bundled wheel (`nvidia-*` + `triton`, ~3.4GB of dead weight for a CPU-only service). Fixed by pinning `torch==2.13.0+cpu` / `torchvision==0.28.0+cpu` via `--extra-index-url https://download.pytorch.org/whl/cpu`.
- **`cc`**: `torch.hub.load("ultralytics/yolov5", ...)` blocks on an interactive y/N "trust this repo?" prompt with no stdin in a container → `EOF when reading a line`, detector silently fails to load (health still returns 200 but `{"status":"degraded"}`). Fixed with `trust_repo=True`.
- **`cc`**: yolov5's hub loader runs its own `check_requirements()` at every startup and demands the literal package `opencv-python` (not `-headless`) by name — our first fix (uninstall GUI build, force-reinstall headless) got silently undone by this auto-update mid-startup. Real fix: stopped fighting it — switched to full `opencv-python`, added the GUI libs it needs (`libgl1`, `libsm6`, `libxext6`, `libxrender1`, `libgomp1`), pre-pinned `ultralytics==8.4.178` to match what the hub repo currently wants so there's no live reinstall at startup.
- **`iqc`**: `uvicorn[standard]` pulled `uvloop`/`httptools`/`websockets`/`watchfiles`, none of which this service uses (no WebSocket routes, no `--reload` in the container). Trimmed to bare `uvicorn`.
- **`ai_service_identification`**: same CPU-wheel bug as `cc` — `docker/requirements-cpu.txt` had `torch==2.13.0` with no `+cpu` suffix while `requirements-gpu.txt` correctly pins `+cu130`. Fixed the same way; confirmed via `pip list` inside the built image that zero `nvidia-*`/`triton` packages are present.
- `ai_service_identification` was moved from its own standalone `docker-compose.yml`/network into the root compose file, onto the shared `herbarium` network.

### GPU passthrough — verified working, nothing extra needed

Ran `docker run --rm --gpus all nvidia/cuda:12.3.1-base-ubuntu22.04 nvidia-smi` — succeeded immediately, no NVIDIA Container Toolkit install, no CUDA toolkit install. This machine: RTX 4050 Laptop GPU, 6GB VRAM, driver 592.82, CUDA 13.1. On Windows + Docker Desktop (WSL2 backend), GPU passthrough is built in — just the regular Windows NVIDIA driver + the WSL2 backend (default). A container only gets GPU access if it explicitly requests it (`deploy.resources.reservations.devices` in compose, or `--gpus`); none of our current services request it, so none of this GPU setup affects them.

**Watch item:** 6GB VRAM is tight for `digitisation_pipeline` (GLM-OCR + a 7B-parameter LLM via Ollama running concurrently). Worth testing incrementally rather than assuming it fits.

### Memory / overhead findings (16GB RAM machine)

- `docker stats` while all 3 containers ran: `ai-identification` 3.56GB (two large models loaded at once), `cc` ~1GB, `iqc` 47MB.
- WSL2 VM: default cap ~7.4GB (50% of 16GB, no `.wslconfig` present), was using 5.1GB, of which ~2.2GB was reclaimable page cache (WSL2 is slow to hand this back to Windows, which makes Windows' "available RAM" reading look worse than the real picture).
- Docker Desktop `AutoStart` is `false` — confirmed it isn't a silent background cost; the overhead only exists while Docker Desktop/WSL2 is actually running.
- `wsl --shutdown` immediately returns all WSL-held RAM to Windows (kills all containers too — only run when fully done with Docker for the session).
- Native `start-dev.ps1` setup (digitisation_pipeline + website + everything) already runs at ~90% RAM on its own. Conclusion: **don't run native dev services and Docker containers for the same services at the same time** — pick one mode per session. This isn't really a "Docker overhead" problem, it's a "16GB RAM vs multi-GB ML models" problem that exists either way.
- Not yet implemented, discussed only: per-container `mem_limit` in compose (so a runaway container gets killed+auto-restarted via `restart: unless-stopped`, containing an OOM instead of it cascading — directly addresses "OOM kills my digitisation pipeline instance" from the native setup); a `.wslconfig` memory cap.

### Cross-machine / multi-teammate networking findings

- Docker's bridge network (`herbarium`) is **local to one Docker engine/host** — it does not span machines. Two people each running `docker compose up` get two separate, unrelated networks; containers on one cannot resolve the other by service name.
- What actually connects two people's containers is unchanged by containerising: plain LAN reachability between hosts, published ports, Windows Firewall allowing inbound LAN traffic (`set-network-private.bat` already handles this — sets the active network to "Private"), and the caller pointing at `http://<other person's LAN IP>:<port>` — exactly the existing `update-ip.ps1` pattern (`CC_CALLBACK_URL`, `OCR_CALLBACK_URL`, etc., keyed by teammate name → LAN IP).
- Running everything in **one** compose stack on **one** machine gets Docker's internal DNS (service-name resolution, e.g. `http://cc:9002`) instead of IP-chasing — but all load lands on one box.
- For running only a subset of services (e.g. splitting the stack between two people), use `docker compose up <service names>` or Compose **profiles** (tag services, `docker compose --profile <name> up`) — not yet implemented in `docker-compose.yml`, discussed as the recommended approach.
- If teammates aren't on the same LAN, **Tailscale** (free, ~10 min/machine) was recommended over AWS: gives every machine a permanent virtual IP that survives WiFi/network switches, which would let `update-ip.ps1` retire entirely. Not yet implemented — just a recommendation on the table.

### Model/weights inventory — fully audited, dead weight identified

Ran an Explore subagent + manual grep across every service. Full findings:

**Confirmed needed (future download-script manifest, ~5.6GB total):**

| Path                                                                                               | Size                                                                         |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `colour_correction/weights/herbarium_region.pt`                                                  | 268MB                                                                        |
| `ai_service_identification/models/*` (4 files: bioclip2, open_clip, class_text_features, stageA) | ~3.2GB                                                                       |
| `digitisation_pipeline/models/glm-ocr/*`                                                         | ~2.06GB                                                                      |
| `digitisation_pipeline/models/glm-ocr-adapter/*`                                                 | ~60MB (confirmed in use — `GLM_ADAPTER_PATH` is set in the real `.env`) |

**Confirmed dead (code-verified, not just doc-inferred — safe to exclude, safe to delete locally to reclaim disk space):**

| Path                                                                                   | Size                    | Evidence                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------------------------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `digitisation_pipeline/models/qwen-vl/` + `qwen-vl-2b/`                            | ~11.1GB                 | `qwen_app.py`/`qwen_pipeline.py` (the only consumers) no longer exist in the codebase; GLM-OCR is the sole OCR engine per `rag-implemented.md`'s own history                                                                                                                                                                                                |
| `digitisation_pipeline/ner-models/`                                                  | 253MB                   | NER was dropped for RAG-guided LLM extraction (same doc)                                                                                                                                                                                                                                                                                                          |
| `digitisation_pipeline/weights/best_line_detection.pt` + `best_line_detection1.pt` | ~43MB                   | Grepped all of `app/` — zero references; only `TEXT_MODEL_PATH` (`best_text_detection.pt`) is wired up in `config.py`. **Note:** these two files ARE committed to git (not gitignored) — removing them needs a `git rm`, not just a disk delete                                                                                                 |
| `digitisation_pipeline/app/gbif_vector_db/` + `gbif_vector_db.zip`                 | 994MB + 663MB ≈ 1.65GB | Its only consumer, `llm_check.py`, no longer exists in the codebase. Grepped every `.py` file for `gbif_vector_db`/`retrieve_context`/`retrieve_per_field` — zero matches anywhere. **This resolves the "another session will audit real dependencies" item from earlier in the conversation — it's dead, confirmed, no further audit needed.** |

**Not a service at all:** `metadata_extraction/` has no app code, no `.env`, nothing tracked in git — it's the user's own staging mirror for *uploading* weights to the `BlueSR/HerbaScan_Weights` HF repo, not something any running service reads.

**Already self-sufficient, no script needed:**

- `digitisation_pipeline/hf_cache/` (`sentence-transformers/all-mpnet-base-v2`) — already auto-downloads via `transformers`/`huggingface_hub` on first boot.
- `digitisation_pipeline/app/categorization_guide_db/` — rebuilt locally via `python app/build_guide_index.py` from YAML source under `resources/categorization_guide/`, not downloaded.
- `digitisation_pipeline/weights/best_text_detection.pt` (the one weights file actually in use there) — already committed to git, ships with every clone.

### Pipeline architecture findings (digitisation_pipeline)

- **Only one LLM is used**: `qwen2.5:7b-instruct` (`config.py` line 50), called once via Ollama in `pass2_llm.py`. `multistage.py`'s `Classifier` is exactly two passes — Pass 1 (`pass1_crosscheck.py`/`pass1_tagger.py`: regex + taxonomy fuzzy-match via `rapidfuzz`, **no LLM**) and Pass 2 (the single LLM call doing extraction + validation together). A separate smaller-model "verify-only" stage was explored in `rag-implemented.md`'s history and abandoned — there is no such stage in the current code.
- **Only one vector DB is alive**: `categorization_guide_db` (Chroma + `sentence-transformers/all-mpnet-base-v2`), wired into Pass 2 via `self.guide.retrieve(...)`. `gbif_vector_db` is the dead one documented above.

### Hugging Face repo

`BlueSR/HerbaScan_Weights` — confirmed **public, no token needed**. Already used today for fully manual "get it from the HF page or a teammate" placement (per `README_MASTER.md`); no download script exists yet for any service. One piece of prior art worth reusing: the sibling HerbaScan repo (`D:\Github\Herbascan`, not part of this monorepo) already has a working downloader against this same HF repo — `herbascan/io/model_manager.py`, CLI `herbascan --check-weights` / `--download-weights <set-name>`, organised into named sets.

## Remaining plan

1. **Build `util/fetch_models.py`** — **done**, see "Model-fetching script" section below. Covers the `ai_service_identification` weights and the GLM-OCR + adapter files, both download-tested end-to-end. `colour_correction`'s weight and the Ollama GGUF are intentionally not both in it — see that section for why.
2. **Dockerise `herbarium_digitisation`** (Laravel) — **done, verified working end-to-end.** See "Herbarium Digitisation (Laravel) container stack" section below for the full writeup. `compose.yaml`/`docker-compose.app.yml` (the app's own dev-mode files, bind-mount-based) are now superseded by the root `docker-compose.yml` for this purpose — not deleted, but no longer the recommended path.
3. **Dockerise `digitisation_pipeline`** — **done, built and verified running (healthy).** See "Digitisation Pipeline container" section below.
4. **Per-container `mem_limit`s** on the compose services — discussed, sized against the `docker stats` numbers above, not yet applied.
5. **Compose profiles** for splitting the stack between teammates (e.g. `profiles: ["mine"]` / `["friend"]`) — discussed, not yet written into `docker-compose.yml`.
6. **Decide and wire the model-fetch automation style**: one-shot setup script run before `docker compose up`, vs. a one-shot init container inside compose that runs automatically every time — not decided yet. `util/fetch_models.py` now exists as the "run manually before `docker compose up`" half of this; wiring it into an init container is still open.
7. **Client-facing `.env` generalisation**: current `.env` files point at specific teammates' LAN IPs (`CC_CALLBACK_URL`, `OCR_CALLBACK_URL`, etc. via `update-ip.ps1`'s `$DevIps` map) — a client PC deployment needs these pointed at `localhost`/the client's own machine instead, not a teammate's IP. Not yet addressed. **Also affects the new Laravel containers specifically:** `REVERB_HOST`/`VITE_REVERB_HOST` get baked into the compiled frontend bundle at `npm run build` time (inside the Docker image build, which currently runs without `.env` present — `.dockerignore` excludes it — so Vite falls back to empty/default values for those). The websocket connection the browser actually uses will need this addressed as part of the same client-facing `.env` pass, not before. Separately spotted but **not fixed** (pre-existing, unrelated to containerisation): `.env` has `MAIL_PORT=465x` — stray trailing `x`, will break mail if/when mail sending is exercised. **New for `digitisation-pipeline`:** `LLM_URL`/`OCR_CALLBACK_URL` are overridden per-container in `docker-compose.yml` (not the real `.env`, which still has a teammate's LAN IP + the real `OCR_CALLBACK_TOKEN`) — same pattern as the Laravel services' `*_SERVICE_URL` overrides, so this item's eventual fix should follow that same convention rather than editing `.env` files directly.
8. **Optional cleanup** (not yet done, no urgency): locally delete the confirmed-dead `qwen-vl`/`qwen-vl-2b`/`ner-models`/`gbif_vector_db` directories (~13GB reclaimable) and `git rm` the two unused `best_line_detection*.pt` files. **New, same category:** `ai_service_identification/models.bak/` — a backup made while testing `fetch_models.py` (see below), confirmed redundant (byte-identical to the re-downloaded files), left for manual deletion (the sandbox's auto-classifier blocked `rm -rf` on it as a blanket policy, unrelated to this specific file).
9. **Tailscale** — recommended as the fix for LAN IP instability (`update-ip.ps1` churn) if the team ever works off the same network; not yet installed/configured by anyone.
10. **`.wslconfig` memory cap** — **done.** `C:\Users\<user>\.wslconfig` now caps WSL2 at 5GB (`[wsl2]` / `memory=5GB`). Takes effect on next WSL2 VM boot — if WSL was already running when the file was created/changed, run `wsl --shutdown` once (kills all running containers, Docker Desktop restarts the VM automatically afterward) to apply it. **Discussed, not applied:** adding `autoMemoryReclaim=gradual` (+ `pageReporting=true`) to the same file would let `vmmem` shrink back down when genuinely idle without lowering the hard ceiling (which risks OOM-killing something under real GPU-pipeline load instead) — recommended over just setting `memory=` lower.
11. **Hard partitions / disk placement for a future server deploy** — discussed only, nothing changed. If the eventual server has a separate data disk, the recommended approach is per-volume `driver_opts: {type: none, o: bind, device: <path>}` on `seaweed-data` (the one that grows unboundedly) and `herbarium-pgdata` in the `volumes:` block, not a blanket Docker-data-root move — not yet applied since the actual server's disk layout isn't known yet.

## Herbarium Digitisation (Laravel) container stack

The core stack (all 7 containers, migrations, HTTP, queue workers, Reverb, the storage-to-SeaweedFS migration, and `db:seed`) has been verified live end-to-end, including from a real PowerShell session (not just Git Bash/WSL) — not just "builds successfully." Thumbnail generation was broken (GD missing JPEG support) as of the last full test pass; fix is in, rebuild/retest was the next step when this doc was last updated — see "First-time setup" and "Bugs hit and fixed" below for exactly where things stood.

### Quick reference — every command you need

```powershell
# Bring the whole stack up (PowerShell)
docker compose up -d pgsql seaweedfs
docker compose up -d app queue-default queue-identification reverb scheduler

# First time only -- accounts, demo data, images, thumbnails (DO NOT repeat -- see below)
$env:SEED_DATA='true'; docker compose up migrate

# If you only need thumbnails (re)generated without touching migrate/seed:
docker compose exec app php -d memory_limit=-1 artisan herbarium:generate-thumbnails
docker compose exec app php -d memory_limit=-1 artisan sample:generate-thumbnails

# Verify which DB a container is actually using
docker compose exec app php artisan db:show
docker compose exec app env | Select-String '^DB_'          # PowerShell
docker compose exec app sh -c "env | grep '^DB_'"            # bash

# Rebuild after ANY Dockerfile change -- all 6 Laravel services share one
# Dockerfile but Compose tags each service's image separately, so rebuild
# all of them together or some will silently stay on the old image:
docker compose build migrate app queue-default queue-identification reverb scheduler
docker compose up -d --force-recreate app queue-default queue-identification reverb scheduler

# Logs / health
docker compose ps
docker logs cos40005_computing_technology_project_a-app-1 --tail 30
docker compose exec pgsql psql -U postgres -d herbarium_db -c "\dt"
```
```bash
# bash/Git Bash equivalent for the seed step
SEED_DATA=true docker compose up migrate
```

Test accounts after seeding (`UsersSeeder`): `test@example.com` / `1234`, and `admin123@gmail.com` / `Admin123!` (role: admin).

### Containers (all in the root `docker-compose.yml`, `herbarium` network)

| Service | What it runs | Port | Notes |
| --- | --- | --- | --- |
| `pgsql` | `postgres:17-alpine` | internal only (5432) | Dedicated to this stack — separate from the pre-existing `docker/postgres` (port 5433, native-dev-only) and `herbarium_digitisation/compose.yaml` (port 5432, standalone dev) Postgres setups. All three are intentionally kept separate, not consolidated. |
| `migrate` | `php artisan migrate --force`, optionally the full first-time-setup bundle (see below) | — | One-shot, exits after running. Everything else `depends_on: migrate: condition: service_completed_successfully`, so nothing races the DB on startup. |
| `app` | `php -S 0.0.0.0:8000 -t public docker/app/router.php` | **8000** | Serves HTTP. |
| `queue-default` | `php artisan queue:work --queue=iqc,cc,default` | — | |
| `queue-identification` | `php artisan queue:work identification_database --queue=identification` | — | |
| `reverb` | `php artisan reverb:start` | **8080** | Websockets. Needed the `pcntl` PHP extension added to the image (see below) — Laravel Reverb uses `SIGINT`/`SIGTERM` constants for graceful shutdown, which don't exist without it. |
| `scheduler` | `php artisan schedule:work` | — | |
| `seaweedfs` | `chrislusf/seaweedfs:4.40` (S3-compatible object storage) | **8333** (S3 API), **8888** (filer UI) | Named volume `seaweed-data`, persists across restarts. Credentials generated at container start from `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` in `herbarium_digitisation/.env` (via `docker/seaweedfs/entrypoint.sh`) — nothing secret is committed to git. The app's actual file storage traffic only ever uses **8333** (S3 API) via `AWS_ENDPOINT`; port 8888 (filer) is a separate native SeaweedFS API/UI the app never calls directly, both are the same one process/container either way. |

All six Laravel containers (`migrate`/`app`/`queue-default`/`queue-identification`/`reverb`/`scheduler`) build from one image (`herbarium_digitisation/docker/app/Dockerfile`) and share one `x-laravel-app` YAML anchor in the compose file for their common config (build, `env_file`, service-name URL overrides, bind mounts) — only `command:`/`ports:`/`depends_on:` differ per service.

### Bringing the whole stack up from scratch

```powershell
docker compose up -d pgsql seaweedfs          # infra first
docker compose up -d app queue-default queue-identification reverb scheduler
                                               # migrate runs automatically first via depends_on
```

First time only, after the stack is up — **one-time seed steps**, not part of normal startup:

```powershell
# 1. Confirm what would move from legacy local storage to SeaweedFS (safe, no writes)
docker compose exec app php artisan storage:migrate-to-s3 --dry-run

# 2. Actually migrate it (idempotent -- skips files already on s3, safe to re-run)
docker compose exec app php artisan storage:migrate-to-s3
```

Why this exists: `storage/app/public/{herbarium-sheets,field-photos}/...` held ~2.1GB of real, DB-linked specimen images from **before** the app fully moved to SeaweedFS. Traced through the code (`SpeciesController::signedUrl()` → `Storage::disk('s3')->temporaryUrl()`, and `herbarium:generate-thumbnails` itself only ever touches `Storage::disk('s3')`) — the running app no longer reads these files locally at all. They were genuinely still needed, just not as a live mount; `storage:migrate-to-s3` is the already-existing, purpose-built command for handing them off once. Ran on 2026-10-18: 707 files, ~2.15GB, 0 failures.

### First-time setup, bundled: `SEED_DATA=true`

The above `storage:migrate-to-s3` + `db:seed` + thumbnail generation (accounts, demo herbarium sheets/photos, their images, thumbnails -- everything the app needs to not be an empty shell) is now bundled into the `migrate` service's own command, gated behind one flag instead of several manual steps:

```bash
SEED_DATA=true docker compose up migrate          # bash
```
```powershell
$env:SEED_DATA='true'; docker compose up migrate   # PowerShell
```

Expands to (see `docker-compose.yml`'s `migrate` service):
```sh
php artisan migrate --force
if [ "$SEED_DATA" = "true" ]; then
  php artisan storage:migrate-to-s3
  php artisan db:seed --force
  php -d memory_limit=-1 artisan herbarium:generate-thumbnails
  php -d memory_limit=-1 artisan sample:generate-thumbnails
fi
```

**Omit the flag (the default) on every later `docker compose up`** — `db:seed` isn't safe to blindly re-run. Most seeders in the chain are idempotent on their own terms (`geonames:import` truncates first; `WfoSeeder` self-guards with a `DB::table('wfo_names')->exists()` check and skips) but `HerbariumSheetsSeeder`/others use plain `insert()`, and `UsersSeeder`'s `User::factory()->count(2)->create()` adds 2 more random users every run. Re-seeding a non-empty DB will duplicate demo rows.

**Test accounts this creates** (`UsersSeeder`): `test@example.com` / `1234`, and `admin123@gmail.com` / `Admin123!` (role: admin).

**Verified 2026-10-18**: `db:seed` ran clean end-to-end (all 14 seeders, confirmed via `docker compose up migrate` from a real PowerShell session, not just Git Bash) after fixing two bugs along the way (missing `pgsql` PHP extension, Faker wrongly excluded by `--no-dev` — see "Bugs hit and fixed" below). The thumbnail generation steps at the end of the bundle (`herbarium:generate-thumbnails`/`sample:generate-thumbnails`) then failed on every single image with `Unable to decode input` — GD was missing JPEG support (see below). Fix is in; a rebuild + retest of just the thumbnail commands (not the whole bundle, since `db:seed` already succeeded) was the next step when this doc was last updated.

**Recovering from a partial `SEED_DATA=true` run** (e.g. seed succeeded but thumbnails failed, like above): don't re-run `SEED_DATA=true docker compose up migrate` — that repeats `db:seed` too. Instead rebuild, recreate, and run just the stuck step directly.

**First clear the flag in your shell** (`Remove-Item Env:SEED_DATA`). `PowerShell` keeps `$env:SEED_DATA` for the whole session, and `up --force-recreate app` re-runs `migrate` first (since `app` depends on it) — with the flag still set, that re-seeds and duplicates every demo row.
```powershell
Remove-Item Env:SEED_DATA -ErrorAction SilentlyContinue
docker compose build migrate app queue-default queue-identification reverb scheduler
docker compose up -d --force-recreate app
docker compose exec app php -d memory_limit=-1 artisan herbarium:generate-thumbnails
docker compose exec app php -d memory_limit=-1 artisan sample:generate-thumbnails
```

`-d memory_limit=-1` is required: PHP's default 128MB runs out decoding the large herbarium scans (`Allowed memory size ... exhausted` in `BinaryImageDecoder.php`). Thumbnail generation is also slow by design — it's sequential and single-core (GD driver, one S3 download/decode/resize/upload per file), so expect many minutes. It's resumable: without `--force` it skips thumbnails that already exist.

**If you already double-seeded** (e.g. 1000 herbarium sheets instead of 500): drop only the Postgres volume and seed once. The S3 images are fine (`storage:migrate-to-s3` skips existing files):
```powershell
Remove-Item Env:SEED_DATA -ErrorAction SilentlyContinue
docker compose down
docker volume rm cos40005_computing_technology_project_a_herbarium-pgdata
docker compose up -d pgsql seaweedfs
$env:SEED_DATA='true'; docker compose up migrate; Remove-Item Env:SEED_DATA
docker compose up -d app queue-default queue-identification reverb scheduler
```

### Images not showing: internal vs public S3 address

The app hands the browser **presigned S3 URLs**, and S3 servers check the signature against the `Host` they receive. Inside Docker the app talks to SeaweedFS as `http://seaweedfs:8333` (`AWS_ENDPOINT` in `docker-compose.yml`), but a browser can't resolve that name. Laravel's stock `temporaryUrl()` signs for `AWS_ENDPOINT` and only then swaps the host to `AWS_TEMPORARY_URL`, so every image URL failed with `SignatureDoesNotMatch` (migrate still "succeeds" — it never serves an image).

Fixed with a custom disk driver (`app/Filesystem/PublicSigningS3Adapter.php`, registered in `AppServiceProvider`, wired in `config/filesystems.php`): all server-side reads/writes keep using `AWS_ENDPOINT` (`seaweedfs:8333`), but presigned URLs are signed for `AWS_PUBLIC_ENDPOINT` (falls back to `AWS_TEMPORARY_URL`).

**Per-server setting:** in `herbarium_digitisation/.env`, set `AWS_TEMPORARY_URL` (or `AWS_PUBLIC_ENDPOINT`) to the address browsers use to reach SeaweedFS, e.g. `http://<server-ip>:8333`. Leave `AWS_ENDPOINT` alone in the compose stack. If a reverse proxy sits in front of port 8333 it must forward the original `Host` header. After changing code or `.env`, recreate `app`, both queue workers, `reverb` and `scheduler` (they load config at start).

### SeaweedFS bucket and `.env` prerequisites

- The S3 bucket (`AWS_BUCKET`, default `herbarium`) is created automatically by the one-shot `seaweed-init` service, which `migrate` waits on. SeaweedFS doesn't create buckets itself, so a wiped `seaweed-data` volume would otherwise fail with `NoSuchBucket`.
- `colour_correction/.env` and `image_quality_check/.env` must exist before any `docker compose` command works (compose validates every service's `env_file`): copy each from its `.env.example`, e.g. `Copy-Item colour_correction\.env.example colour_correction\.env`.

### Image size: 9.08GB → 2.27GB

In order of impact:
1. **`.dockerignore`'d `uploads/` and `storage/app`** (was the single biggest win: a `COPY . .` layer alone was 4.04GB). `uploads/` turned out to be Pest test pollution (`UploadedFile::fake()->image()` writes real files, unlike `Storage::fake()`) — disposable. `storage/app` held the real data above, handled by the migration step instead of a permanent mount into every container.
2. **`composer install --no-dev`** — pest/pint/sail/boost/pail/mockery are dev-only, confirmed nothing in `app/` or registered providers references them. `fakerphp/faker` was initially excluded the same way but had to be moved back (see "Bugs hit and fixed" below) — it's a genuine runtime dependency of the real seeders, not just test fixtures.
3. Dropped `git`/`curl`/the composer binary from the final runtime stage — nothing at runtime shells out to them.
4. PHP base image pinned `8.4` → `8.2` to match the team's actual dev PHP version (`composer.json` only requires `^8.2`; running a different minor version in containers than what's dev-tested was an unforced variable).
5. **Not trimmed, by design**: `public/sample/`+`public/sample_thumbnails/` (~625MB) — traced via `GenerateSampleThumbnails.php` to real reference photos the identification result cards serve directly (not S3-backed like the herbarium sheets). Legitimate shipped content, not leftover data — removing it would be a feature change, not a Docker optimisation, so left as-is.

### Bugs hit and fixed along the way

- **Stale `bootstrap/cache/packages.php`/`services.php`**: generated by a previous full (dev-included) `composer install` on the host, referenced `Laravel\Boost\BoostServiceProvider` — which `--no-dev` correctly excludes from `vendor/`. Baking the stale cache into the image crashed every container on boot (`Class "Laravel\Boost\BoostServiceProvider" not found`). Fixed by excluding those two files via `.dockerignore` and regenerating them in the Dockerfile (`RUN php artisan package:discover --ansi`, after `vendor`/`public/build` are copied in).
- **Reverb needs `pcntl`**: added to `docker-php-ext-install` in the final stage only (frontend stage never runs `reverb:start`).
- **`storage:link` can't be a one-shot step**: it creates a symlink inside *that specific container's own filesystem*. Doing it only in the one-shot `migrate` container (as the original dev-mode entrypoint did) would never help `app`, since they don't share a filesystem. Moved into the shared `entrypoint.sh`, run on every container's boot — cheap, idempotent, no cross-container race (unlike real DB migrations, which stay a genuine one-shot in `migrate`).
- **Compose doesn't build one shared image for services with identical `build:` blocks** — each service gets its own separately-tagged image. `docker compose build reverb` alone left `app`/`queue-default`/`queue-identification`/`scheduler` on a stale pre-fix image (harmless here since only Reverb needed `pcntl`, but worth knowing: rebuild *all* affected services explicitly, e.g. `docker compose build migrate app queue-default queue-identification reverb scheduler`, not just the one you're debugging).
- **`GeonamesSeeder` needs the native `pgsql` PHP extension, not just `pdo_pgsql`**: `geonames:import` uses raw `pg_*` functions (`pg_copy_from` etc.) for a fast bulk `COPY`, bypassing Laravel's PDO layer entirely for performance. Failed with `The native pgsql PHP extension is required (COPY is not reachable through PDO)` until added to `docker-php-ext-install`.
- **Faker wrongly caught by `--no-dev`**: `fakerphp/faker` was in `require-dev`, which is the Laravel convention — but this app's seeders (`UsersSeeder`'s `User::factory()->create()`, plus `DemoLeafMeasurementSeeder`/`InferencesSeeder`/`AssociatedSpeciesSeeder`/the `PcdImageFactory`/`InstitutionsFactory` factories) call `fake()` as part of the *real* `db:seed` flow, not just tests. Failed with `Call to undefined function Database\Factories\fake()`. Fixed by moving `fakerphp/faker` from `require-dev` to `require` in `composer.json` and regenerating `composer.lock` (`composer update fakerphp/faker`) — a deliberate exception to the dev/prod split, not an oversight, because this app uses factories outside of tests.
- **GD missing JPEG support**: `docker-php-ext-install gd` alone doesn't link libjpeg on modern PHP Docker images — it needs `docker-php-ext-configure gd --with-jpeg` run first, plus the `libjpeg-dev` apt package (we only had `libpng-dev`). Confirmed via `php -i | grep -i jpeg` inside the container showing no `JPEG Support` line at all. Broke `herbarium:generate-thumbnails`/`sample:generate-thumbnails` completely (`Unable to decode input` on every `.jpg`, 100% failure rate) since every seeded image in this app is a JPEG. Fixed by adding `libjpeg-dev` and the configure step before `docker-php-ext-install gd` in the final stage.
- **The in-app "Service Status" dashboard isn't container-topology-aware** (`ServiceStatusController.php`) — it does a raw TCP `fsockopen` per service, built for the native dev topology where everything shares one host network namespace. In containers, 4 of its checks don't mean what they look like they mean:
  - **Laravel** and **Reverb** checks use `config('app.url')`/`REVERB_HOST`, which is the host's own LAN IP (e.g. `172.17.97.232`) — a container generally can't "hairpin" back to its own host's external LAN IP that way on Docker Desktop. This is a false negative, not a real outage; both were independently confirmed working via `curl`/log output in this session. Not fixed (would need code changes to the controller to special-case container mode); flagged as a known gap below.
  - **Vite** check defaults to `127.0.0.1:5173` — correctly shows offline, since this deployment never runs a Vite dev server at all (the production build is already baked into the image). Not a bug.
  - **SeaweedFS** check defaults to `127.0.0.1:8888`, which inside the `app` container is itself, not the `seaweedfs` container. This one **is** fixed — added `SEAWEED_FILER_URL: http://seaweedfs:8888` to the `x-laravel-app` environment block, which the controller already supported as an override.

### Known gaps / not addressed here

- Item 7 above (client-facing `.env`/LAN IPs) — still applies, and now also covers `VITE_REVERB_HOST` getting baked into the frontend bundle at image-build time.
- `herbarium_digitisation/compose.yaml` and `docker-compose.app.yml` (the app's own older dev-mode compose files) still exist, now superseded but not removed — ask before deleting, someone may still be using them for quick bind-mounted Laravel-only dev.
- `MAIL_PORT=465x` typo in `.env` (pre-existing, not introduced here).
- The Service Status dashboard's Laravel/Reverb checks will show "offline" from inside the containerised stack even when both are genuinely fine (see "Bugs hit and fixed" above) — cosmetic, not fixed. Fixing it properly means adding container-aware override env vars to `ServiceStatusController.php` (mirroring the `VITE_DEV_SERVER_URL`/`SEAWEED_FILER_URL` pattern it already has), which is an app code change, not just compose config — hasn't been done.

## Digitisation Pipeline container

`digitisation_pipeline/Dockerfile` (new) + `.dockerignore` (new), wired into `docker-compose.yml` as `digitisation-pipeline` (port 8002, GPU-reserved via `deploy.resources.reservations.devices`). Built and running (healthy) at time of writing.

- **Base**: `python:3.11-slim`, not an `nvidia/cuda` base image — `requirements.txt`'s `torch==2.5.1+cu121` (pulled via `--extra-index-url` from `download.pytorch.org`) drags in its own CUDA runtime as separate `nvidia-*-cu12` pip packages (cublas, cudnn, cusparse, nccl, etc.), so no system-wide CUDA toolkit is needed in the image. GPU passthrough itself was already confirmed working at the Docker/WSL2 level (see above).
- **Models stay off the image**: only `weights/best_text_detection.pt` (small, already committed to git) is `COPY`'d in. `models/` (GLM-OCR + adapter, ~2.1GB) is bind-mounted at runtime (`${DIGITISATION_MODELS_DIR:-./digitisation_pipeline/models}:/app/models:ro`), same pattern as `ai-identification`.
- **Categorization-guide Chroma index is baked at build time** (`RUN python build_guide_index.py`, from the committed YAML under `resources/categorization_guide/`) rather than generated at first boot — deterministic from source, so no runtime network dependency on `sentence-transformers/all-mpnet-base-v2` downloading on first request.
- **Bug hit and fixed**: `ImportError: libgthread-2.0.so.0: cannot open shared object file` from `cv2` at container startup — `libglib2.0-0` was missing from the `apt-get install` list (the `ai_service_identification` Dockerfile already has it; this one didn't, initially copied an incomplete subset). Fixed by adding `libglib2.0-0` + `libxcb1` alongside the existing `libgl1`/`libsm6`/`libxext6`/`libxrender1`/`libgomp1`.
- **Image size — two things worth knowing**:
  1. Real size is **~3.82GB** (down from ~3.9GB after a cache-stripping step — see below). Most of that is the GPU/CUDA stack itself (torch+cu121's `nvidia-*-cu12` deps, `bitsandbytes`' prebuilt kernels, `transformers`/`accelerate`/`peft`, `chromadb` + its own dependency tree) and is not meaningfully reducible without either accepting CPU-only inference (not viable — see below) or a bigger architecture change (e.g. an `nvidia/cuda` base + `torch --no-deps` reusing system CUDA libs, which may be a wash since that base image isn't small either).
  2. **`docker images`/`docker system df -v` report a wildly inflated size for this image (~11.2GB) — this is wrong, not real.** Confirmed via `docker inspect <image> --format '{{.Size}}'` and `docker save <image> | wc -c`, both of which agree on the real ~3.82GB figure. Root cause appears to be BuildKit's default provenance/attestation manifest (visible in the build log as `exporting attestation manifest` / `exporting manifest list`) confusing Docker Desktop's size accounting for locally-built images. Tried disabling it via Compose's `build.provenance: false` / `build.sbom: false` (added to the `digitisation-pipeline` service) — **did not work**, the attestation manifest still gets exported and `docker images` still shows the inflated number. Not worth more effort chasing (purely cosmetic, doesn't affect real disk usage or deployment) — **use `docker inspect --format '{{.Size}}'` as the source of truth for this image's size going forward, not `docker images`.**
- **Cache-stripping**: the `pip install` `RUN` step also deletes `__pycache__`, `tests`/`test` dirs, and `*.pyc` files from `site-packages` in the *same layer* (Docker layers are append-only — doing this in a later `RUN` would hide the files from the final filesystem but not actually shrink the image). Saved ~80MB — modest, as expected, since none of the real weight (CUDA libs) is cache/test files.
- **GPU is not optional for this service** — `models.py`'s `load_glm()` only applies 4-bit quantization `if gpu`; without CUDA it silently falls back to full-precision CPU loading, and `README_MASTER.md` already warns "DO NOT run the OCR service without a GPU — unoptimized and will freeze the machine." Confirmed this isn't a viable size-reduction lever.

## Ollama / LLM serving — kept, not replaced with raw HF transformers

Decision (asked and confirmed by the user): keep Ollama as a dedicated `ollama` service in `docker-compose.yml` rather than loading `qwen2.5:7b-instruct` in-process via `transformers`. Reasons, grounded in the actual code: `app/stages/pass2_llm.py`'s static prompt prefix is written to lean on Ollama's own prefix-cache reuse (a comment in that file says so explicitly), and Ollama wraps `llama.cpp`, which runs a GGUF-quantized 7B model far more VRAM-efficiently than `transformers`+`bitsandbytes` would — relevant given the already-flagged 6GB-VRAM squeeze with GLM-OCR also resident.

**Current state of the `ollama` service (went through a few iterations, landed on the simplest one for now):**

1. First pass: `ollama` service pulled `qwen2.5:7b-instruct` from the public Ollama registry at boot (`docker/ollama/entrypoint.sh`, `ollama pull`). Works, currently what the running container actually has loaded.
2. Discovered the HF repo (`BlueSR/HerbaScan_Weights`) already has a pre-packaged bundle for this exact model under `metadata_extraction/ollama/qwen2.5-7b-instruct/` (`Modelfile`, `LICENSE`, `qwen2.5-7b-instruct-q4_k_m.gguf`, ~4.68GB) — someone had already staged it for upload, matching the project's "every weight comes from one HF repo" pattern used for GLM-OCR etc.
3. Explicit instruction from the user: comment out the `ollama pull` line for now ("deal with it another time"), and have the container fetch directly from HF instead, with **no need to rebuild/rerun the currently-running container** to test it right away. Current `docker/ollama/entrypoint.sh`:
   - `ollama pull` line commented out (left in place, not deleted, with a note).
   - Instead `curl`s `Modelfile` + the GGUF straight from `https://huggingface.co/BlueSR/HerbaScan_Weights/resolve/main/metadata_extraction/ollama/qwen2.5-7b-instruct/` into `/root/.ollama/hf-stage/qwen2.5-7b-instruct/` (persisted in the `ollama-data` volume — only downloads once), then `ollama create qwen2.5:7b-instruct -f Modelfile`.
   - This needed a new `docker/ollama/Dockerfile` (`FROM ollama/ollama:0.32.6` + `apt-get install curl ca-certificates`) — the official image has **neither** `curl` nor `wget`, confirmed by actually running one and checking. `ollama` service in `docker-compose.yml` now `build: ./docker/ollama` instead of a bare `image:` reference.
4. **Not yet tested** — the currently-running `ollama` container is still on the old pull-based setup (works fine, untouched per the user's "no need to rerun the container" instruction). The HF-direct-fetch path is written but unverified; whoever picks this up next should `docker compose up -d --force-recreate ollama` and confirm the `curl`+`ollama create` sequence actually works before relying on it.
5. `util/fetch_models.py` deliberately does **not** include the Ollama bundle files — the container fetches its own copy now, so having the host-side script fetch the same 4.68GB GGUF too would just double the download for no reason.

## Model-fetching script (`util/fetch_models.py`)

Manifest-driven: each entry is just `{"repo_path": ..., "local_path": ...}` (HF repo path, and where it belongs in this project relative to the repo root) — deliberately decoupled, so the HF repo's folder layout never has to match the project's. `--check-only` reports what's missing without downloading; a normal run skips anything already present (existence check only, no size/hash verification — kept intentionally simple for now).

**Tested end-to-end, both confirmed working:**
- The 4 `ai_service_identification` weights (bioclip2, open_clip, class_text_features, stageA) — full ~3.2GB download tested by moving the real files aside first (not deleting — kept as a safety net), re-downloading, and confirming byte-identical sizes against the originals. Idempotency (re-run skips existing files) also confirmed.
- GLM-OCR + adapter (7 + 2 files) — confirmed already uploaded to the HF repo under a `metadata_extraction/models/glm-ocr(-adapter)/` prefix (the local staging mirror folder got pushed to HF as-is); `local_path` maps these to `digitisation_pipeline/models/...` instead. Tested by moving aside just the smallest file (`adapter_config.json`, 1.5KB — not the 2.2GB model file, no need to re-prove the mechanism at that cost) and confirming it re-downloaded identically.

**Not yet usable — known gaps in the manifest:**
- `colour_correction/weights/herbarium_region.pt` — added as a real entry (mirroring the `ai_service_identification` convention), but confirmed via `list_repo_files` that it is **not actually on the HF repo yet** — will 404 until someone uploads it there under that same path.
- `qwen2.5:7b-instruct` (Ollama) — intentionally excluded; see the Ollama section above.

## Docker disk space

`docker system df` / `docker system df -v` (verbose, per-image/volume/cache-entry breakdown) are the commands to check this. Found and addressed this session:

- **41.15GB of build cache system-wide, 13.32GB reclaimable** — mostly duplicate layers from repeated rebuilds (e.g. the `libglib2.0-0` fix invalidated and re-cached the entire 6.76GB `pip install` layer for `digitisation-pipeline`). `docker builder prune -f` reclaimed exactly the 13.32GB marked reclaimable — safe, only removes cache not tied to any current image, doesn't touch unrelated projects' images on this machine (this Docker Desktop instance has a lot of unrelated project images/containers from other coursework — hadoop, minikube, smartplanner, react-web, etc. — important to not blanket-prune `-a` or touch those without asking).
- **Flagged, not deleted**: `cc-test` (9.48GB!) and `iqc-test` (603MB) — old manually-built test images, superseded by the compose-managed `cc`/`iqc` images. Not something built this session; left for the user to decide on deleting.
- **The `digitisation-pipeline` image-size reporting bug** — see "Digitisation Pipeline container" above. Short version: `docker images` says ~11.2GB, reality (via `docker inspect`/`docker save`) is ~3.82GB. Trust `docker inspect` for this image.
