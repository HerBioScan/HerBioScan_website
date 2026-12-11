# Deployment Handbook

> **Historical log.** This handbook records how the Dockerisation was done and may be out of date. For current setup steps, see [`QUICKSTART.md`](QUICKSTART.md) (Docker) or [`QUICKSTART-DEV.md`](QUICKSTART-DEV.md) (native).

Handover notes for the Dockerisation effort. Goal: containerise every service for a foolproof client-PC setup, starting from a native (`start-dev.ps1`) dev environment spread across teammates' machines by LAN IP.

**For the copy-paste first-time setup steps, see [`QUICKSTART.md`](QUICKSTART.md).** Everything below is the reference documentation: why each step works the way it does, what's in each volume, env-file/profile requirements, and the historical record of how the Dockerisation effort got here. The "Detailed Setup Guide" section immediately below was verified live (2026-10-28) against this repo's actual `docker-compose.yml` and `.env.example` files, including a clean run against a brand-new, fully isolated Postgres volume to simulate a true first-time clone.

## Detailed Setup Guide

### Why the base stack needs no native installs at all

The root `docker-compose.yml` ships its own Postgres (`pgsql`) and SeaweedFS (`seaweedfs`) containers — unlike the older, superseded `herbarium_digitisation/docker-compose.app.yml` (just the Laravel app, assuming a Postgres/SeaweedFS already running natively on the host). The root compose file is the one to use now; `docker-compose.app.yml`/`compose.yaml` still exist but are dev-only bind-mount setups, not the recommended path (see "Remaining plan" item 2 further below).

### Postgres credentials — fully decoupled from `herbarium_digitisation/.env` (fixed 2026-10-28)

`herbarium_digitisation/.env`'s `DB_*` values are for a **native** Postgres install (README Master §3) and will usually hold a different password than whatever you'd want for a throwaway Docker container. Rather than requiring the two to be kept in sync by hand (the earlier, since-superseded fix — see `DOCKER_SETUP_ISSUES.md` issue 2), `docker-compose.yml`'s `x-laravel-app` environment block now overrides `DB_DATABASE`/`DB_USERNAME`/`DB_PASSWORD` (not just `DB_HOST`/`DB_PORT` as before) for every Laravel container, and both `pgsql`'s `POSTGRES_PASSWORD` and `digitisation-pipeline`'s `PG_DSN` (used by Pass 1's `TAXONOMY_SOURCE=postgres` taxonomy cross-check) read the same `DOCKER_DB_PASSWORD` root-`.env` variable (default `postgres` if unset). Docker's Postgres credentials are now self-contained and never read from `herbarium_digitisation/.env` at all.

**Caveat, confirmed live**: this only controls what a *brand-new* `herbarium-pgdata` volume gets initialized with. `POSTGRES_PASSWORD` (and by extension `DOCKER_DB_PASSWORD`) is a no-op against an *existing* volume — Postgres only applies it once, at first initialization. If you inherit a volume from before this fix (or from a session that used a different `DOCKER_DB_PASSWORD`), `migrate` will fail with "password authentication failed" regardless of what the variable says now. Fix: either recall/set `DOCKER_DB_PASSWORD` to whatever that volume was actually initialized with, or accept the reset (confirmed safe — nothing in any of the Docker-stack volumes is unrecoverable, see the table below) and recreate it:

```powershell
docker compose stop pgsql
docker compose rm -f pgsql
docker volume rm herbioscan_website_herbarium-pgdata   # wipes seeded DB rows only
docker compose up -d pgsql
docker compose up migrate                                                  # re-migrates the fresh volume
```

### What's in each named volume, and what it costs to lose

| Volume               | Holds                                                                                                              | Cost to rebuild                                                                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `herbarium-pgdata` | The Docker stack's Postgres data — users, herbarium sheet/species rows, WFO taxonomy import, published SDM models | `migrate --seed` is fast; a full WFO re-import + SDM re-publish means re-downloading ~14.7GB (SDM outputs, a plain directory tree on the HF repo — no longer a zip, see below) + ~600MB (WFO) via `fetch_models.py --sdm --wfo` |
| `seaweed-data`     | SeaweedFS's actual object storage — every specimen image/thumbnail the Docker app has stored                      | `fetch_models.py --images` (~2GB) + `storage:migrate-to-s3` + thumbnail generation                                                                      |
| `ollama-data`      | Cached Ollama GGUF model (~4.7GB)                                                                                  | Re-downloads automatically on next boot                                                                                                                     |
| `cc-torch-cache`   | yolov5 detector's torch hub cache                                                                                  | Re-downloads automatically on next boot                                                                                                                     |

Nothing in any of these is permanently unrecoverable — everything is re-derivable from `fetch_models.py` plus the seeders/publish commands. The only real cost is bandwidth/time, not data loss.

### Env files — what's actually required, confirmed via `docker compose config`

Compose validates an `env_file:` only for services actually in the resolved service set — a profile-gated service's `.env` requirement is invisible until that profile is activated. Confirmed live: `docker compose config` with no `--profile` flags succeeds even with `ai_service_identification/.env` missing; adding `--profile id` immediately fails with "env file ... not found" until it's created. So:

- **Always required** (default profile, no flags): `herbarium_digitisation/.env`, `image_quality_check/.env`, `colour_correction/.env`.
- **Required only once that profile is used**: `ai_service_identification/.env` (`--profile id`), `digitisation_pipeline/.env` (`--profile dig`).
- **Optional, defaults exist either way**: root `.env` (`HERBASCAN_CALLBACK_TOKEN`, `VITE_REVERB_APP_KEY`, `AWS_PUBLIC_ENDPOINT`, `DOCKER_DB_PASSWORD` all fall back harmlessly if unset — though `HERBASCAN_CALLBACK_TOKEN` and `VITE_REVERB_APP_KEY` only matter once `--profile herbascan`/realtime are actually exercised), `../HerBioScan-Segmentation/herbascan/api/.env` (`required: false`, only matters for `--profile herbascan`).

### Token/key generation inside Docker — why `--show` is required

Every `php artisan` command that writes back to a `.env` file (plain `key:generate`, or anything else that calls Laravel's `setKeyInEnvironmentFile()`-style helpers) assumes a `.env` file exists at the app's base path. Inside a container there isn't one — `env_file:` only injects variables into the process environment, it never copies the file itself into the image or a volume. So those commands error with a missing-file exception inside Docker. `key:generate --show` and `tinker --execute="echo ...` both only print, never write, so they work identically inside a container — confirmed live, including the full Laravel bootstrap (DB wait, `storage:link`) that runs before any command via `entrypoint.sh`. Generate, then paste the result into the real `.env` file on the host by hand.

Note the container's `entrypoint.sh` waits for Postgres before running *anything*, including a one-off `docker compose run --no-deps` command — so `pgsql` must already be up even just to generate a key, regardless of `--no-deps`.

### Model weights (`fetch_models.py`)

Run on the **host** (needs `pip install huggingface_hub`; there's no in-container equivalent set up). A plain `python fetch_models.py` fetches everything in the base manifest: `ai_service_identification`'s 4 weight files (~3.2GB), GLM-OCR + adapter (~2.1GB), and colour_correction's `herbarium_region.pt` (~270MB, path fixed 2026-10-28 — see `DOCKER_SETUP_ISSUES.md`). The sibling HerbaScan repo's `measurement_pipeline` weight sets (under `../HerBioScan-Segmentation/weights/...`, ~18GB) are a separate opt-in `--herbascan` flag (fixed 2026-10-28 — it used to run unconditionally even without `../HerBioScan-Segmentation` cloned or `--profile herbascan`, install report finding F-12), same pattern as `--images`/`--sdm`/`--wfo` for demo data (2.1GB/14.7GB/600MB respectively) — only fetch what you'll actually use. `--sdm`'s SDM outputs (`sdm_pipeline/outputs`) are a plain directory tree on the HF repo (fetched 2026-10-28, the old `outputs.zip` no longer exists there), fetched the same way as the HerbaScan weights (`snapshot_download`, no zip/extract step); `--images`' two zips still are real zips, downloaded then extracted. `--check-only` reports every group regardless of flags, so a missing file is always visible without having to guess which flag covers it.

**Failure handling (fixed 2026-10-28, confirmed live)**: each entry is now fully independent — a 404, network drop, or disk-full error on one file is caught, printed as `[FAIL]`, and does not stop the rest of the manifest from being attempted. A real (non-`--check-only`) run ends with a `fetched/already present/failed` summary and exits non-zero only if something genuinely failed; re-running the same command retries only what's missing or failed (everything already present is skipped). Verified by injecting a deliberately-bad manifest entry between two real ones: the bad entry logged `[FAIL]` with the actual 404 from Hugging Face, every other entry still ran, and the exit code was 1.

### Networking: local vs. decoupled mode, and profiles

Two independent switches — see `docker-compose.yml`'s own header comment for the authoritative, always-current version of this:

- **Profiles** (`--profile id`/`dig`/`herbascan`) control *which* services this machine runs. Turning one off after it's been up needs an explicit `docker compose stop <service>` — `docker compose up -d` alone won't stop an already-running profile service.
- **Network mode** controls *where* a running service looks for its neighbours: local (default, Docker service names like `http://iqc:9001`) vs. decoupled (`docker compose -f docker-compose.yml -f docker-compose.decoupled.yml up -d`, every backend-to-backend link falls back to each service's own `.env` LAN IP — for splitting the stack across multiple machines, same flow as native `update-ip.ps1`). See "Running the stack" further below for the full writeup, including the `COMPOSE_FILE`/`COMPOSE_PROFILES` env-var shortcuts.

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
- For running only a subset of services (e.g. splitting the stack between two people), use `docker compose up <service names>` or Compose **profiles** (tag services, `docker compose --profile <name> up`) — **done, see "Running the stack" below**, via the existing `id`/`dig`/`herbascan` profiles rather than new per-teammate ones (`--profile` picks *which* services a machine runs; it was already generic enough not to need teammate-specific names).
- **Decoupled network mode — done, see "Running the stack" below.** `docker-compose.decoupled.yml`, loaded alongside the base file, makes every backend-to-backend link fall back to each service's own real `.env` LAN IP instead of the Docker-internal service name — i.e. `update-ip.ps1`'s exact flow, just pointing at separate Docker hosts' published ports instead of separate native processes. **Implementation note for whoever touches this next**: a plain `KEY: null` in an override file's `environment:` map does **not** fall through to `env_file` — confirmed by testing (`docker compose config` kept showing the literal override, not the `.env` value) and by Docker's own docs (`environment` always takes precedence over `env_file` for a given key, null or not). The working mechanism is the `!override` YAML tag applied to the whole `environment:` mapping, which replaces it outright instead of merging key-by-key — so a key simply omitted from the override's mapping is no longer declared anywhere, and only then does `env_file` supply it. Verified via `docker compose -f docker-compose.yml -f docker-compose.decoupled.yml config` for every affected service before trusting it.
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
| `digitisation_pipeline/models/qwen-vl/` + `qwen-vl-2b/`                            | ~11.1GB                 | `qwen_app.py`/`qwen_pipeline.py` (the only consumers) no longer exist in the codebase; GLM-OCR is the sole OCR engine per `rag-implemented.md`'s own history. **Deleted from disk 2026-10-25** (confirmed zero code references, zero git-tracked files first) — `digitisation_pipeline/models/` now only has `glm-ocr/`+`glm-ocr-adapter/`.    |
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
5. **Compose profiles** for splitting the stack between teammates — **done, 2026-10-25**, but solved differently than originally sketched: rather than new `["mine"]`/`["friend"]` profiles, the existing `id`/`dig`/`herbascan` profiles already express "which services this machine runs," and a new `docker-compose.decoupled.yml` (loaded alongside the base file) handles "where each running service looks for its neighbours" as a separate, orthogonal switch. See "Running the stack" below.
6. **Decide and wire the model-fetch automation style**: one-shot setup script run before `docker compose up`, vs. a one-shot init container inside compose that runs automatically every time — not decided yet. `util/fetch_models.py` now exists as the "run manually before `docker compose up`" half of this; wiring it into an init container is still open.
7. **Client-facing `.env` generalisation**: current `.env` files point at specific teammates' LAN IPs (`CC_CALLBACK_URL`, `OCR_CALLBACK_URL`, etc. via `update-ip.ps1`'s `$DevIps` map) — a client PC deployment needs these pointed at `localhost`/the client's own machine instead, not a teammate's IP. Not yet addressed. **Also affects the new Laravel containers specifically:** `REVERB_HOST`/`VITE_REVERB_HOST` get baked into the compiled frontend bundle at `npm run build` time (inside the Docker image build, which currently runs without `.env` present — `.dockerignore` excludes it — so Vite falls back to empty/default values for those). The websocket connection the browser actually uses will need this addressed as part of the same client-facing `.env` pass, not before. Separately spotted but **not fixed** (pre-existing, unrelated to containerisation): `.env` has `MAIL_PORT=465x` — stray trailing `x`, will break mail if/when mail sending is exercised. **New for `digitisation-pipeline`:** `LLM_URL`/`OCR_CALLBACK_URL` are overridden per-container in `docker-compose.yml` (not the real `.env`, which still has a teammate's LAN IP + the real `OCR_CALLBACK_TOKEN`) — same pattern as the Laravel services' `*_SERVICE_URL` overrides, so this item's eventual fix should follow that same convention rather than editing `.env` files directly.
8. **Optional cleanup** — **partially done 2026-10-25**: `qwen-vl`/`qwen-vl-2b` (~11.3GB) deleted from the live `digitisation_pipeline/models/` on disk. Still outstanding: `ner-models`/`gbif_vector_db` directories (~1.9GB reclaimable) and `git rm` the two unused `best_line_detection*.pt` files. **New, same category:** `ai_service_identification/models.bak/` — a backup made while testing `fetch_models.py` (see below), confirmed redundant (byte-identical to the re-downloaded files), left for manual deletion (the sandbox's auto-classifier blocked `rm -rf` on it as a blanket policy, unrelated to this specific file).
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
docker logs herbioscan_website-app-1 --tail 30
docker compose exec pgsql psql -U postgres -d herbarium_db -c "\dt"
```

```bash
# bash/Git Bash equivalent for the seed step
SEED_DATA=true docker compose up migrate
```

Test accounts after seeding (`UsersSeeder`): `test@example.com` / `1234`, and `admin123@gmail.com` / `Admin123!` (role: admin).

### Containers (all in the root `docker-compose.yml`, `herbarium` network)

| Service                  | What it runs                                                                             | Port                                               | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------ | ---------------------------------------------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pgsql`                | `postgres:17-alpine`                                                                   | internal only (5432)                               | Dedicated to this stack — separate from the pre-existing `docker/postgres` (port 5433, native-dev-only) and `herbarium_digitisation/compose.yaml` (port 5432, standalone dev) Postgres setups. All three are intentionally kept separate, not consolidated.                                                                                                                                                                                                                                                       |
| `migrate`              | `php artisan migrate --force`, optionally the full first-time-setup bundle (see below) | —                                                 | One-shot, exits after running. Everything else `depends_on: migrate: condition: service_completed_successfully`, so nothing races the DB on startup.                                                                                                                                                                                                                                                                                                                                                                 |
| `app`                  | `php -S 0.0.0.0:8000 -t public docker/app/router.php`                                  | **8000**                                     | Serves HTTP.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `queue-default`        | `php artisan queue:work --queue=iqc,cc,default`                                        | —                                                 |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `queue-identification` | `php artisan queue:work identification_database --queue=identification`                | —                                                 |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `reverb`               | `php artisan reverb:start`                                                             | **8080**                                     | Websockets. Needed the `pcntl` PHP extension added to the image (see below) — Laravel Reverb uses `SIGINT`/`SIGTERM` constants for graceful shutdown, which don't exist without it.                                                                                                                                                                                                                                                                                                                             |
| `scheduler`            | `php artisan schedule:work`                                                            | —                                                 |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `seaweedfs`            | `chrislusf/seaweedfs:4.40` (S3-compatible object storage)                              | **8333** (S3 API), **8888** (filer UI) | Named volume `seaweed-data`, persists across restarts. Credentials generated at container start from `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` in `herbarium_digitisation/.env` (via `docker/seaweedfs/entrypoint.sh`) — nothing secret is committed to git. The app's actual file storage traffic only ever uses **8333** (S3 API) via `AWS_ENDPOINT`; port 8888 (filer) is a separate native SeaweedFS API/UI the app never calls directly, both are the same one process/container either way. |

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
docker volume rm herbioscan_website_herbarium-pgdata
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

## SSD handover copy (2026-10-25)

Goal: hand a friend a physical SSD (`D:\FYP_App`) they can `docker compose up` from with no further setup beyond installing Docker Desktop. Covers two sibling folders — this repo (as `HerbaScan_App`) and the separate `HerbaScan` measurement-pipeline repo (not part of this monorepo, lives one level up from it on disk via `../HerbaScan` — see `fetch_models.py`'s new entries below).

### What happened to the sibling `HerbaScan` repo first

Before copying this project, the sibling `HerbaScan` repo (`C:\xampp\htdocs\HerbaScan\HerbaScan`, cloned inside a folder of the same name) was flattened to `C:\xampp\htdocs\HerbaScan` — removes the redundant nesting GitHub's clone behaviour forces. Hit a genuine Windows case-insensitive-filesystem bug doing this: a single `mv HerbaScan/* .` silently merged the `herbascan` package into the still-being-drained `HerbaScan` source dir instead of relocating it (destination name `herbascan` resolved to the same filesystem entry as the sibling `HerbaScan` dir, since NTFS is case-insensitive). Fixed by renaming the leftover container out of the way first, then moving the package, then removing the empty leftover — no data lost, verified via `git status` (clean) and `herbascan.py --check-weights` (resolved correctly from the new location) afterward.

`herbascan/io/model_manager.py` (`herbascan --download-weights <set>`, HF repo `BlueSR/HerbaScan_Weights`, prefix `measurement_pipeline/`) was then used to fetch the `ruler` and `segmentation` weight sets (ruler classifier + binarizer + segmentation model) into `weights/`, both before and after the flatten (re-verified after). **`detection`, `samhq`, and `ruler_reference` weight sets are still missing** — not requested this session, so left alone. This matters for the SSD: see "Known gap" below.

This project's own `fetch_models.py` was then extended with entries pointing at `../HerbaScan/weights/...` for the ruler_classifier + segmentation files, so a single `python fetch_models.py --check-only` from this repo's root can report on both projects' weights going forward (though it currently only has entries for the two sets fetched this session, not all of HerbaScan's weight sets).

### Copying this repo to `D:\FYP_App\HerbaScan_App`

Initial `robocopy` with `/XD`/`/XF` exclusions copied **48GB** — far more than expected. Root cause, found by breaking down size per top-level directory:

- **Three directories unrelated to `docker-compose.yml` entirely** (no service references them) made up **22.8GB**: `sdm_pipeline/` (13.7GB — a standalone R species-distribution-modelling project; almost all of it is `outputs/` — generated climate-projection `.tif` rasters, 9 species × ~51 scenario/GCM/period combinations × ~40MB each, not unoptimised code, just the product of ensemble-SDM combinatorics), `metadata_extraction/` (6.5GB — a stale pre-`digitisation_pipeline` staging mirror used once to upload weights to HF, not read by anything live), `util/` (2.5GB — personal one-off download/downscale scripts + their output; superseded, nothing at runtime reads it — see "Known gap" below for why this question matters).
- `digitisation_pipeline/models/qwen-vl`+`qwen-vl-2b` (11.3GB confirmed-dead, see "Model/weights inventory" above) — robocopy's `/XD` only reliably matched single-segment directory names, not the multi-segment relative paths (`herbarium_digitisation\storage\app` etc.) passed for the other exclusions, so several intended exclusions silently didn't take and had to be cleaned up post-copy instead.
- Stale pre-SeaweedFS-migration data that leaked through the same way: `herbarium_digitisation/storage/app` (2.0GB) + `uploads` (1.2GB), plus various `digitisation_pipeline` debug/output dirs (~1GB combined).

**Caught by running `git status` in the destination afterward** (do this after any bulk exclusion-based copy): the blanket post-copy cleanup of `storage/app` and `digitisation_pipeline/images` deleted **11 git-tracked files** along with the legitimate untracked cruft (2 sample pipeline test images — `chusquea.jpeg`, `melu_handwritten_0.jpg` — and 9 small fixtures under `storage/app`, mostly `.gitignore`s + one identification-pipeline sample CSV/images set). Cross-checked every deleted directory with `git ls-files <dir>` to tell tracked-but-swept-up files apart from genuine untracked cruft before restoring just those 11 from source. Final size after all cleanup: **7.0GB**. Verified afterward: all 4 `.env` files present, `glm-ocr`+`glm-ocr-adapter`+`ai_service_identification/models`+`colour_correction/weights` all present, `vendor`/`node_modules` correctly absent (rebuilt by the Dockerfiles' own `composer install`/`npm ci`, confirmed by reading `herbarium_digitisation/docker/app/Dockerfile`), `.git` present and functional (`status`/`log`/`remote` all resolve correctly from the new path — Windows NTFS copies don't embed absolute worktree paths that would break this).

**Known gap, deliberately left as-is per user decision**: the real specimen images backing any `SEED_DATA=true` seed only exist in the local Docker volume `cos40005_computing_technology_project_a_seaweed-data` (2.16GB) — not in any project file, so no file copy could have captured it. Not exported to the SSD. Consequence: the friend's `docker compose up` + build + `SEED_DATA=true` seed will work completely normally (migrations, all services, DB seed, live pipeline runs on newly-uploaded images) — only the specific thumbnails/photos tied to the *old* demo dataset will be missing/broken, since their bucket files don't exist in a fresh volume. Nothing else is affected.

### Copying the sibling `HerbaScan` repo to `D:\FYP_App\HerbaScan`

Done in an earlier session (not detailed here) — includes a pre-built image export, `herbascan-latest.tar` (7.07GB, confirmed via `docker image inspect herbascan:latest --format '{{.Size}}'` to match the locally-loaded image exactly). `docker/docker-compose.yml` (not at repo root — note the path) defines `herbascan-api` (port 9000) and a one-shot `herbascan-cli` profile, both `image: herbascan:latest` with a `build:` fallback (`context: ..`, `dockerfile: docker/Dockerfile`), weights bind-mounted (`../weights:/app/weights`), both GPU-reserved (`nvidia`, `capabilities: [gpu]`).

**The Dockerfile build path is not just "sufficient", it's slow and failure-prone to skip the tar for**: it's a multi-stage `nvidia/cuda:12.1.1-cudnn8-devel` build that compiles `detectron2`'s CUDA ops from source (vendored under `detectron2/`, not on PyPI) — needs `nvidia-container-toolkit` on the host, internet access during build (apt + pip + the deadsnakes PPA for Python 3.12), and meaningful build time. **Recommend `docker load -i herbascan-latest.tar` first** (loads the already-built `herbascan:latest` image directly, no compile step) — `docker compose up` will then use that image as-is without rebuilding, since Compose only rebuilds on an explicit `--build`. Fall back to `docker compose build` from source only if the tar is missing/corrupt or the image needs to change.

**Known gap, same project, more severe than `HerbaScan_App`'s**: weights are genuinely incomplete, not just something the copy missed — confirmed via `herbascan.py --check-weights` on both the source and the SSD copy (identical state, so not a copy artifact): only `ruler` and `segmentation` weight sets are present. **`detection` (`acd`/`pcd`/`landmarks` — the actual leaf/ruler detection models), `samhq` (SAM-HQ segmentation refinement), and `ruler_reference` (CLIP + LightGlue ruler matching) are all missing.** This means a large part of the pipeline cannot run yet, on either copy. Fetch with `herbascan --download-weights <set>` (or no argument for all three remaining sets) — not done this session, flagged here so it isn't mistaken for "ready."

### SSD setup steps (for whoever picks up the drive)

```powershell
# 0. Prerequisites: Docker Desktop installed and running. For HerbaScan specifically,
#    an NVIDIA GPU + driver + nvidia-container-toolkit if running herbascan-api/-cli
#    (both services declare deploy.resources.reservations.devices: nvidia).

# 1. HerbaScan_App (this repo) — from D:\FYP_App\HerbaScan_App
docker compose up -d                          # everything except id/dig profiles
# Optional, heavier/GPU-dependent profiles:
docker compose --profile id up -d             # + ai-identification
docker compose --profile dig up -d            # + ollama, digitisation-pipeline
# First time only, to get demo DB data (see "Known gap" above re: missing old images):
$env:SEED_DATA='true'; docker compose up migrate; Remove-Item Env:SEED_DATA

# 2. HerbaScan (sibling repo) — from D:\FYP_App\HerbaScan
docker load -i herbascan-latest.tar           # fast path: use the pre-built image
cd docker
docker compose up -d herbascan-api            # or: docker compose run --rm herbascan-cli
#   ^ falls back to `docker compose build` automatically only if no matching
#     image/Dockerfile change forces one; add --build explicitly to force a rebuild.

# 3. Before relying on HerbaScan's detection/SAM-HQ/ruler-reference features:
cd D:\FYP_App\HerbaScan
python herbascan.py --check-weights          # confirms the gap above
python herbascan.py --download-weights       # fetches everything still missing
```

## Running the stack (2026-10-25)

Two independent switches, both just `docker compose` flags/files — neither changes which commands you type day to day beyond this.

**Switch 1 — which services this machine runs** (`--profile`, already existed): `id` = `ai-identification`, `dig` = `ollama`+`digitisation-pipeline`, `herbascan` = `herbascan-api`+`herbascan-cli` (new this session — see "SSD handover copy" above for how `herbascan-api`/`-cli` got added to this compose file). Everything else always starts.

**Switch 2 — where a running service looks for its neighbours** (which compose files you load, new this session): local (service names, one host) vs. decoupled (`.env`'s real LAN IPs, services possibly on different hosts). `docker-compose.decoupled.yml` is a second file loaded *alongside* the base one — it's never valid alone.

```powershell
# Local, everything except id/dig/herbascan (the common case)
docker compose up -d

# Local, all three profiles too
docker compose --profile id --profile dig --profile herbascan up -d

# Decoupled (this machine's containers reach other machines' containers by
# real LAN IP, same as the native update-ip.ps1 setup) -- combine with
# whichever profile flags make sense for what THIS machine runs:
docker compose -f docker-compose.yml -f docker-compose.decoupled.yml --profile herbascan up -d

# Shortcut for either switch, once per PowerShell session instead of
# repeating flags on every command:
$env:COMPOSE_FILE = 'docker-compose.yml;docker-compose.decoupled.yml'   # decoupled mode on (';' on Windows; ':' only works on Linux/macOS)
Remove-Item Env:COMPOSE_FILE                                            # back to local mode
$env:COMPOSE_PROFILES = 'id,dig,herbascan'                              # all profiles on
```

**First-time seed data** (either switch, unaffected by network mode): `$env:SEED_DATA='true'; docker compose up migrate` — see "First-time setup, bundled" above for what this actually does and why not to repeat it.

### First-time setup / pulling updates (`git pull` → `fetch_models.py` → `docker compose up --build`)

```powershell
git pull
python fetch_models.py                          # fetches weights -- see gaps below
docker compose up --build -d                     # NOT just `up -d` -- see why below
```

`--build` (not a separate `build` then `up`) rebuilds every service in the resolved set before starting them, using Docker's layer cache (fast if nothing actually changed) -- and since it targets the whole default service list in one shot, it naturally rebuilds all 6 Laravel containers together instead of just `app`, sidestepping the "shared image, only one got rebuilt" trap documented above. Add profile flags the same way as everywhere else: `docker compose --profile id --profile dig --profile herbascan up --build -d`.

Two concrete gaps to know about, not hypothetical:

- **`.env` files are gitignored, so `git pull` never touches them.** A pull that adds a *new* required variable won't be caught automatically -- diff against the committed `.env.example` files to catch it. Not theoretical: this session's own changes added a root `.env.example` requiring `HERBASCAN_CALLBACK_TOKEN`, which a plain `git pull` elsewhere would silently miss (Compose just warns "defaulting to a blank string" rather than failing loudly).
- **`fetch_models.py` doesn't cover everything yet.** It has entries for `ai_service_identification`, GLM-OCR+adapter, and (as of 2026-10-25) only HerbaScan's `ruler_classifier`+`segmentation` sets -- `detection`/`samhq`/`ruler_reference` aren't in it. `colour_correction/weights/herbarium_region.pt`'s entry exists but will 404 (confirmed not actually uploaded to the HF repo yet -- see "Model-fetching script" above). Ollama's model is intentionally **not** in there at all -- the `ollama` container fetches its own GGUF from HF directly at boot, which needs internet at *container startup*, not at `fetch_models.py` time. Run `python fetch_models.py --check-only` after pulling to see current gaps rather than assuming it's complete.

### Updating a client PC's deployment (pull, build, recreate)

```powershell
git pull

# Rebuild every service whose code/deps actually changed. All 6 Laravel
# services share ONE image (see the "Compose doesn't build one shared image"
# gotcha above) -- rebuild all 6 together even if the change only touched
# code one of them runs, or the other 5 silently keep running the old image:
docker compose build migrate app queue-default queue-identification reverb scheduler
docker compose build iqc cc                                    # if these changed
docker compose --profile id build ai-identification             # if this changed
docker compose --profile dig build digitisation-pipeline        # if this changed
docker compose --profile herbascan build herbascan-api herbascan-cli   # if this changed

# Recreate so the new images actually get used -- migrate re-runs its
# migrations automatically (new ones apply, old ones no-op, as long as
# SEED_DATA isn't set), then app/queue/reverb/scheduler wait on it the
# same way they do on first boot:
docker compose up -d
```

Env-only changes (`.env`, `docker-compose.yml`'s `environment:` block, no code/deps) skip `build` entirely — just `docker compose up -d --force-recreate <service>`. The reverse mistake is the trap: recreating without rebuilding when code *did* change is a no-op, since the container just restarts from the same old image (no bind-mounted source anywhere in this project — see "How rebuilds work" below).

**`docker compose build` and profiles — verified for `up`/`config`, inferred (not yet empirically confirmed) for `build` itself:** plain `docker compose build` (no service names, no `--profile`) builds every *default-on* service but skips `ai-identification`/`ollama`/`digitisation-pipeline`/`herbascan-api`/`herbascan-cli` entirely — confirmed via `docker compose config --services` returning a project model that already excludes them before any subcommand runs, the same resolution step `up`/`down`/`ps`/`logs` all share. Docker's own docs don't spell this out explicitly for `build` specifically (checked both the CLI reference and the profiles guide — neither mentions it), so treat this as architecturally very likely but not yet proven by actually running `docker compose build` live (daemon was unreachable from this session when this was written). To build everything in one shot: `docker compose --profile id --profile dig --profile herbascan build`. Naming a service explicitly still bypasses profile filtering regardless (`docker compose build herbascan-api` works with no `--profile herbascan`), same exception as `up`.

### How rebuilds work (no bind-mounted source anywhere)

Confirmed by reading every service's Dockerfile directly: `colour_correction`, `image_quality_check`, `ai_service_identification`, and `digitisation_pipeline` all `COPY app/ ./app/` (or equivalent) at build time; Laravel's `herbarium_digitisation/docker/app/Dockerfile` does the same for PHP source. None of `docker-compose.yml`'s `volumes:` mount application source — only `storage/app`/`uploads` (Laravel user data), `weights`/`models` (ML weights), and `corrected_output`/torch cache. So the rule is uniform across every service, deliberately (this is a "foolproof client-PC deployment" setup, not a dev hot-reload one):

- **Source code change** → needs `build` + recreate. Editing a `.py`/`.php`/`.js` file on the host does nothing to a running container until the image is rebuilt.
- **Dependency change** (`requirements.txt`/`composer.json`/`package.json`) → needs `build` + recreate, for the same reason (install happens in a `RUN` layer).
- **`.env`/`environment:` change only** → no `build` needed, just recreate (`up -d --force-recreate <service>`, or plain `up -d`, which detects the config changed and recreates on its own).

### HerbaScan cross-links — now fully wired (local mode); decoupled mode needs one more file to exist

Two links, both async (confirmed via reading `HerbascanService.php` and `routes/api.php` directly, not assumed from doc comments):

- **Laravel → HerbaScan** (`HerbascanService::submitJob`/`submitStoredImages`/`resegment`, via `config('services.herbascan.url')` ← `HERBASCAN_SERVICE_URL`): now overridden to `http://herbascan-api:9000` in `x-laravel-app`'s `environment:` block, same pattern as `IQC_SERVICE_URL`/`CC_SERVICE_URL`. Only takes effect once `herbascan-api` is actually running (`--profile herbascan`) — otherwise harmless, same as any unreachable internal name.
- **HerbaScan → Laravel** (job-status + resegment-completion callbacks, `routes/api.php`'s `internal/herbascan/jobs/{jobId}/{status,resegment}` group, guarded by `VerifyCallbackToken` checking `services.herbascan.callback_token` ← `HERBASCAN_CALLBACK_TOKEN` in `herbarium_digitisation/.env`): `herbascan-api` now gets `LARAVEL_CALLBACK_URL=http://app:8000/api/internal/herbascan/jobs` and `LARAVEL_CALLBACK_TOKEN=${HERBASCAN_CALLBACK_TOKEN}` in its own `environment:` block.

**The token substitution needed a new root-level `.env`** (`.env.example` committed, real `.env` gitignored via the existing bare `.env` pattern in `.gitignore`) — Compose's `${VAR}` substitution in `docker-compose.yml` reads only from the project's root `.env`/shell environment, it cannot reach into `herbarium_digitisation/.env` (a different service's `env_file`) to pull the same value across. **Not done — needs a manual step**: the sandbox's auto-classifier blocked writing the real token value into a new file (flagged as "credential materialization"), so `.env.example` has a blank placeholder only. Whoever picks this up needs to copy `herbarium_digitisation/.env`'s `HERBASCAN_CALLBACK_TOKEN` value into a new root `.env` by hand (`Copy-Item .env.example .env` then paste the value in) before this link will actually authenticate.

**Decoupled mode's HerbaScan callback specifically needs one more thing to exist**: `herbascan-api`'s `env_file` now optionally points at `../HerBioScan-Segmentation/herbascan/api/.env` (`required: false`, since it genuinely doesn't exist yet — only `.env.example` does). Until someone creates that real file with `LARAVEL_CALLBACK_URL`/`LARAVEL_CALLBACK_TOKEN` filled in (mirroring `update-ip.ps1`'s own existing-but-stale reference to `D:\Github\Herbascan\herbascan\api\.env` — same file, just at this project's current path), decoupled mode leaves those two vars completely unset for `herbascan-api`, i.e. callbacks silently disabled, same as running it with no env at all today.

**AI identification uses an inbound key, not a callback token.** Identification is synchronous (Laravel waits on `/predict` + `/heatmap`), so `ProcessIdentificationJob` sends `X-Service-Token` from `services.identification_pipeline.api_key` ← `IDENTIFICATION_API_KEY` in `herbarium_digitisation/.env`, and `ai-identification` checks it against `IDENTIFICATION_API_KEY` in its own `ai_service_identification/.env` (compose `env_file`, `required: false`; `load_dotenv()` when run outside Docker) — same pattern as IQC/CC/OCR, no root `.env` involved. A mismatch shows up as identification jobs failing with `Prediction failed: {"detail":"Invalid or missing service token."}`.

## Docker disk space

`docker system df` / `docker system df -v` (verbose, per-image/volume/cache-entry breakdown) are the commands to check this. Found and addressed this session:

- **41.15GB of build cache system-wide, 13.32GB reclaimable** — mostly duplicate layers from repeated rebuilds (e.g. the `libglib2.0-0` fix invalidated and re-cached the entire 6.76GB `pip install` layer for `digitisation-pipeline`). `docker builder prune -f` reclaimed exactly the 13.32GB marked reclaimable — safe, only removes cache not tied to any current image, doesn't touch unrelated projects' images on this machine (this Docker Desktop instance has a lot of unrelated project images/containers from other coursework — hadoop, minikube, smartplanner, react-web, etc. — important to not blanket-prune `-a` or touch those without asking).
- **Flagged, not deleted**: `cc-test` (9.48GB!) and `iqc-test` (603MB) — old manually-built test images, superseded by the compose-managed `cc`/`iqc` images. Not something built this session; left for the user to decide on deleting.
- **The `digitisation-pipeline` image-size reporting bug** — see "Digitisation Pipeline container" above. Short version: `docker images` says ~11.2GB, reality (via `docker inspect`/`docker save`) is ~3.82GB. Trust `docker inspect` for this image.
