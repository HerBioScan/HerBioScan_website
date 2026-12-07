# Docker Quick Start — First-Time Setup

## Automated version

`quickstart.ps1` (repo root) runs everything in the **Manual version** below for you.
Prerequisite: Docker Desktop installed and running, nothing else.

```powershell
.\quickstart.ps1              # base stack: herbarium_digitisation + iqc + cc
.\quickstart.ps1 -Status      # read-only -- report what's missing/broken, change nothing
```

Safe to re-run: never regenerates a token/`APP_KEY` that's already set, never re-seeds a
database that already has rows, and never overwrites a `.env` that already exists.

Variations (combine freely, e.g. `-Profiles id -SkipImages`):

| Command                                | Adds                                                                                              | Extra download |
| --------------------------------------- | --------------------------------------------------------------------------------------------------- | ---------------- |
| `.\quickstart.ps1 -Profiles id`        | species identification (`ai-identification`)                                                       | included in the base fetch |
| `.\quickstart.ps1 -Profiles dig`       | OCR (`digitisation-pipeline` + `ollama`) — GPU required                                           | included in the base fetch (GLM-OCR weights) |
| `.\quickstart.ps1 -Profiles herbascan` | HerbaScan (leaf/plant measurements) — GPU required; clones `../HerBioScan-Segmentation/detectron2` if missing     | ~18GB |
| `.\quickstart.ps1 -Sdm`                | species-distribution maps, published once the DB is seeded                                          | ~13.6GB |
| `.\quickstart.ps1 -Redis`              | brings up `redis` and points `SESSION_DRIVER`/`CACHE_STORE`/`QUEUE_CONNECTION` at it                | — |
| `.\quickstart.ps1 -Full`               | everything above at once (`-Profiles id,dig,herbascan -Sdm -Redis`)                                 | ~34GB total |
| `.\quickstart.ps1 -SkipImages`         | skips the ~2.1GB demo image set (homepage gallery stays empty)                                      | saves ~2.1GB |
| `.\quickstart.ps1 -SkipModels`         | skips model weights + images entirely                                                               | saves everything above |
| `.\quickstart.ps1 -RotateS3Secret`     | replaces the default SeaweedFS secret before first boot                                             | — |

Gotchas that flags don't cover:
- `-Profiles dig` needs no manual weights: the GLM-OCR weights land in
  `digitisation_pipeline\models\glm-ocr` as part of `fetch_models.py`'s default fetch
  (unless you pass `-SkipModels`), and Ollama's own container fetches `qwen2.5:7b-instruct`
  itself on first start. It still needs an NVIDIA GPU.
- `-Profiles herbascan` needs the sibling `../HerBioScan-Segmentation` repo already cloned yourself;
  the script only clones `detectron2` into it, not `HerbaScan` itself.
- `-Profiles herbascan`/`-Full`'s `herbascan-api` build installs Python 3.12 from
  `ppa:deadsnakes/ppa` (Ubuntu 22.04 only ships 3.10) — that's a third-party Launchpad
  PPA outside this repo's control, and it does go down (`503 Service Unavailable` on
  every apt mirror, build fails after several minutes of retries with
  `E: Unable to locate package python3.12`). Nothing here can fix that; it just means
  the PPA is unreachable right now — retry the build later.
- `-Sdm` needs the base stack already seeded (species names have to exist in
  `plant_species` first) — the script always runs seeding (if needed) before SDM.
- `-Redis` is fully optional and off by default — `CACHE_STORE`/`SESSION_DRIVER`/
  `QUEUE_CONNECTION` all default to `database` in `.env.example`, so skipping it changes
  nothing. Flipping `SESSION_DRIVER` logs out everyone currently signed in (old sessions
  live in Postgres, redis starts empty) — re-running `-Redis` is safe, it only flips a
  driver that's still on `database`. See [`README_MASTER.md`](../README_MASTER.md)'s
  "Redis (optional — cache/session/queue)" section for why it exists and how to benchmark it.
- WFO species data and decoupled mode (services split across machines) aren't covered
  by any flag — see their own sections below.

For the native (non-Docker) equivalent, see [`QUICKSTART-DEV.md`](QUICKSTART-DEV.md) and
`dev-quickstart.ps1` — note that script deliberately never covers HerbaScan or SDM; use
this script's `-Profiles herbascan`/`-Sdm`, or the manual steps below, instead.

## Manual version

Copy-paste, in order, from the repo root (PowerShell). No native PHP/Composer/Postgres/SeaweedFS install needed — only Docker Desktop.

Verified live (2026-10-28) against this repo's actual `docker-compose.yml` and `.env.example` files, including a clean run against a brand-new, fully isolated Postgres volume to simulate a true first-time clone. For *why* each step works the way it does, troubleshooting beyond the quick list below, and the full architecture/history, see [`DEPLOYMENT_HANDBOOK.md`](DEPLOYMENT_HANDBOOK.md).

```powershell
# 0. Prerequisites: Docker Desktop installed and running. That's it for the base
#    stack. GPU profiles (--profile dig/id/herbascan) just need the normal NVIDIA
#    Windows driver -- Docker Desktop's WSL2 backend does GPU passthrough on its
#    own, no separate CUDA toolkit or Container Toolkit install needed.
#    If you also run native dev services (start-dev.ps1, weed.exe, php artisan
#    serve) on this machine, stop them first -- Docker's containers publish the
#    same ports (8000, 8333, 8080, 9001, 9002, ...) and the two can't share them.

# 1. Env files -- .\setup-env.ps1 copies every .env.example you'll need and
#    never overwrites one that already exists, so re-running it later (e.g.
#    after deciding to turn on a profile) only fills in what's missing. Treat
#    the root .env as required, not optional: skipping it is the single most
#    common reason Reverb (realtime updates) silently stays off -- its
#    VITE_REVERB_APP_KEY, filled in during step 2, only exists there. See
#    "If something doesn't come up" if realtime still doesn't work after that.
.\setup-env.ps1                              # base stack: root + herbarium_digitisation + iqc + cc
.\setup-env.ps1 -Profiles id,dig             # add if you'll use --profile id / dig
.\setup-env.ps1 -Profiles herbascan          # add only for decoupled mode (see below) -- in local
                                              #   mode compose sets HerbaScan's config itself

# 2. Generate APP_KEY and the callback tokens. pgsql has to be up first (every
#    Laravel container's entrypoint waits for it before running anything), and
#    plain `key:generate` can't write a .env file that doesn't exist inside the
#    container -- always use --show and paste the result in by hand:
docker compose up -d pgsql
docker compose run --rm --no-deps app php artisan key:generate --show
# -> paste into herbarium_digitisation\.env as APP_KEY=base64:...

docker compose run --rm --no-deps -e HOME=/tmp -e XDG_CONFIG_HOME=/tmp app php artisan tinker --execute="echo implode(PHP_EOL, ['HERBASCAN_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'HERBASCAN_API_KEY='.bin2hex(random_bytes(32)), 'IQC_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'CC_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'OCR_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'IDENTIFICATION_API_KEY='.bin2hex(random_bytes(32)), 'REVERB_APP_ID='.random_int(100000, 999999), 'REVERB_APP_KEY='.bin2hex(random_bytes(20)), 'REVERB_APP_SECRET='.bin2hex(random_bytes(20))]);"
# -> paste all nine into herbarium_digitisation\.env, AND copy these out to
#    where else they're needed:
#      IQC_CALLBACK_TOKEN            -> image_quality_check\.env
#      CC_CALLBACK_TOKEN             -> colour_correction\.env
#      OCR_CALLBACK_TOKEN            -> digitisation_pipeline\.env      (--profile dig only)
#      IDENTIFICATION_API_KEY        -> ai_service_identification\.env  (--profile id only)
#      HERBASCAN_API_KEY             -> ..\HerBioScan-Segmentation\herbascan\api\.env (--profile herbascan only;
#                                        that file must already exist -- see step 1's herbascan
#                                        profile. Unlike HERBASCAN_CALLBACK_TOKEN below, this key
#                                        is NOT wired through docker-compose.yml at all, only
#                                        through that optional env_file, so skipping this paste
#                                        leaves /api/v1/measure and /resegment failing closed
#                                        with 401 even though everything else comes up fine)
#      HERBASCAN_CALLBACK_TOKEN      -> also paste into root .env (Compose can't read it
#                                        out of herbarium_digitisation\.env for substitution)
#      REVERB_APP_KEY                -> also paste into root .env as VITE_REVERB_APP_KEY
#                                        (same value, NOT REVERB_APP_SECRET). Do this BEFORE
#                                        step 4's first `docker compose up -d` -- it's a Vite
#                                        build-time value, baked into the frontend bundle by
#                                        `docker/app/Dockerfile`'s ARG, not read at container
#                                        start. On a true first-time clone step 4 builds the
#                                        `app` image fresh, so getting it into root .env by then
#                                        is enough; if `app` was already built before you set it
#                                        (e.g. you're fixing this after the fact), it won't take
#                                        effect until you rebuild: `docker compose build app &&
#                                        docker compose up -d app`. This is the one value that
#                                        silently leaves realtime off if skipped or stale --
#                                        no error, Reverb just never connects.

# 2b. Optional but recommended for anything beyond a local test: replace the
#    default SeaweedFS (S3) secret. herbarium_digitisation\.env.example ships
#    AWS_SECRET_ACCESS_KEY=herbarium_secret_key_change_this, and port 8333 is
#    published on all interfaces, so the default is guessable by anyone who can
#    reach it. There is NO s3.json to edit in Docker -- the seaweedfs container
#    regenerates /etc/seaweedfs/s3.json from this .env on every start (see
#    docker\seaweedfs\entrypoint.sh), so the app and SeaweedFS can't disagree.
#    (C:\seaweedfs\s3.json in README_MASTER.md is the native, non-Docker setup.)
docker compose run --rm --no-deps -e HOME=/tmp app php -r "echo bin2hex(random_bytes(24));"
# -> paste into herbarium_digitisation\.env as AWS_SECRET_ACCESS_KEY=<that value>
#    (leave AWS_ACCESS_KEY_ID=herbarium_access as is). Do this BEFORE step 4's
#    first `docker compose up -d`. If the stack is already up, recreate everything
#    that loaded the old value (the data volume is kept; the secret isn't stored in it):
#      docker compose up -d --force-recreate seaweedfs app queue-default queue-identification reverb scheduler

# 3. Model weights -- the base stack only needs colour_correction's
#    herbarium_region.pt (~270MB); GPU-profile weights are much bigger, see
#    DEPLOYMENT_HANDBOOK.md before turning those on.
#
#    One venv at the repo root covers every Python-only step in this file --
#    this fetch plus the raster export in the SDM section further down --
#    neither is containerised. Skip the first two lines if .venv already exists:
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install huggingface_hub -r sdm_pipeline\requirements.txt
python fetch_models.py --check-only   # see what's missing first
python fetch_models.py                # fetch it

#    Seeded specimen images -- REQUIRED for the homepage gallery, thumbnails and
#    the demo leaf measurements. Skipping this still "succeeds" (500 sheets get
#    seeded) but every sheet has no image path, so the gallery is empty and
#    DemoLeafMeasurementSeeder reports "Found 0 herbarium sheets". Do it BEFORE step 5.
python fetch_models.py --images       # ~2.1 GB: herbarium-sheets + field-photos originals
#    Real digitisation jobs (RealDigitisationJobSeeder, last in db:seed). Only once
#    database\data\real_jobs\jobs.json exists in the repo; without the files the jobs still
#    seed but their images 404:
python fetch_models.py --digitisation-samples
#    fetch_models.py does NOT fetch seeder_image_mapping.csv, which the seeders
#    use to link each sheet row to its image. It sits at the root of the same
#    Hugging Face repo; without it every sheet_original_path is seeded as NULL. The util\ folder isn't
#    in git (a fresh clone has no app\Console\util) and shutil.copy won't create it,
#    so make it first or the copy fails with FileNotFoundError:
New-Item -ItemType Directory -Force herbarium_digitisation\app\Console\util | Out-Null
python -c "from huggingface_hub import hf_hub_download; import shutil; shutil.copy(hf_hub_download('BlueSR/HerbaScan_Weights', 'seeder_image_mapping.csv'), r'herbarium_digitisation\app\Console\util\seeder_image_mapping.csv')"
Test-Path herbarium_digitisation\app\Console\util\seeder_image_mapping.csv   # must print True

# 4. Bring the whole base stack up -- one command correctly orders everything
#    (pgsql -> seaweed-init -> migrate -> app/queue/reverb/scheduler, iqc/cc
#    alongside) via depends_on. This also does the FIRST build of the `app`
#    image, which is what bakes in step 2's VITE_REVERB_APP_KEY -- if you're
#    running this `up -d` again after `app` was already built once before
#    that key was in root .env, use `docker compose up -d --build` instead:
docker compose up -d

# 5. First time only -- seed demo accounts/sheets/thumbnails (skip on every
#    later `up`; db:seed is not safe to re-run, see DEPLOYMENT_HANDBOOK.md):
$env:SEED_DATA='true'; docker compose up migrate; Remove-Item Env:SEED_DATA
```

```powershell
# Check it worked -- with_original and with_thumb should be 500, not 0 (the
# homepage gallery needs thumbnails):
docker compose exec -T pgsql psql -U postgres -d herbarium_db -c "select count(*) sheets, count(sheet_original_path) with_original, count(sheet_thumbnail_path) with_thumb from herbarium_sheets;"
```

```powershell
# RECOVERY ONLY -- skip this block if the check above showed 500.
# If you already seeded without the images and the CSV (empty homepage gallery,
# with_original = 0): don't re-run the seed on top of the existing rows -- db:seed
# duplicates them. Do step 3's --images and CSV download first, then drop only the
# Postgres volume and seed once. The images are uploaded to SeaweedFS by the same
# SEED_DATA run (storage:migrate-to-s3), so nothing else is needed. This DELETES
# the database, including any jobs you've run, so only do it on a fresh setup:
Remove-Item Env:SEED_DATA -ErrorAction SilentlyContinue
docker compose down
docker volume rm herbioscan_website_herbarium-pgdata
docker compose up -d pgsql seaweedfs
$env:SEED_DATA='true'; docker compose up migrate; Remove-Item Env:SEED_DATA
docker compose up -d app queue-default queue-identification reverb scheduler
```

Done: `http://localhost:8000`, login `test@example.com` / `1234` (or `admin123@gmail.com` / `Admin123!`).

> **Resetting the DB later, not just on first-time setup:** dropping/re-seeding
> the Postgres volume again (e.g. repeating the recovery block above, or
> running `migrate:fresh --seed` by hand inside the `app` container instead
> of through the `migrate` service) wipes `sheet_thumbnail_path`/
> `photo_thumbnail_path` even though the images themselves are untouched —
> they live in the separate `seaweed-data` volume. Always bring the DB back
> up with `SEED_DATA=true docker compose up migrate` (which re-links them via
> both thumbnail commands), not a bare `migrate --seed`; see
> [`DEPLOYMENT_HANDBOOK.md`](DEPLOYMENT_HANDBOOK.md)'s "Recovering from a
> partial `SEED_DATA=true` run" if you need to re-link without repeating
> `db:seed`.

For `--profile herbascan` only, do this once BEFORE the first build. The image build runs `pip install detectron2/` (it compiles the CUDA ops itself -- you don't run `setup.py`), but `..\HerBioScan-Segmentation\detectron2\` is gitignored, so a fresh clone doesn't have it and the build fails with "File 'detectron2/' does not exist":

```powershell
# Skip if ..\HerBioScan-Segmentation\detectron2\setup.py already exists. If your team has a
# patched copy, copy that folder in instead of cloning upstream.
if (-not (Test-Path ..\HerBioScan-Segmentation\detectron2\setup.py)) { git clone --depth 1 https://github.com/facebookresearch/detectron2.git ..\HerBioScan-Segmentation\detectron2 }
docker compose --profile herbascan up -d --build herbascan-api   # long first build: compiles detectron2's CUDA ops
```

```powershell
# OPTIONAL heavier services, once their own .env (step 1) and weights are in place.
# --profile herbascan also needs `python fetch_models.py --herbascan` (~18GB, not
# fetched by the plain run in step 3):
docker compose --profile id up -d              # + ai-identification (CPU by default)
docker compose --profile dig up -d             # + ollama, digitisation-pipeline (GPU required)
docker compose --profile herbascan up -d herbascan-api   # + HerbaScan (sibling ../HerBioScan-Segmentation repo, GPU required)
```

Which service gives you what (a base-stack `up -d` only runs the first two):

- **Image quality (`iqc`) and colour correction (`cc`)**: base stack.
- **Leaf/plant measurements for a newly uploaded sheet**: produced by HerbaScan, the `herbascan` profile above. Its CSV is what the app saves into `plant_measurements` when the job completes, so with only the base stack an upload gets no measurements. It needs `python fetch_models.py --herbascan` first (large), an NVIDIA GPU, and `HERBASCAN_CALLBACK_TOKEN` in the root `.env`.
- **Label text (OCR)**: `dig` profile. **Species identification**: `id` profile.

## SDM (species distribution models) setup

Powers `/species-distribution`, the specimen-detail map inset, and the `/map` range-overlay toggle. No profile and no GPU needed: it only reads pre-generated outputs that `docker-compose.yml` already bind-mounts read-only into `app`. Do this any time after step 4 (base stack up) and step 5 (seeded -- `plant_species` has to already contain the matching species, or every species comes back "[unmatched]"):

```powershell
# Fetches sdm_pipeline\outputs\ (~13.6GB zip, ~13.7GB extracted) AND
# sdm_pipeline\data\env\predictors_full.tif (~1.8GB -- needed by the
# env-lookup step below) in the same run:
python fetch_models.py --sdm
#    herbarium_digitisation\.env.example already has the right defaults
#    (SDM_PIPELINE_OUTPUT_PATH=../sdm_pipeline/outputs, SDM_OUTPUTS_DISK=local,
#    SDM_OUTPUTS_PREFIX=sdm) -- nothing to edit for a first run.

# Both one-time per outputs\ folder -- same root .venv as step 3 above
# (reactivate it first if this is a new terminal; its rasterio/numpy deps
# were already installed there, nothing more to pip install):
#  - export_web_rasters.py shrinks each raster ~35-40x so /species-distribution
#    loads in ~1s instead of ~20s -- sdm:publish below prefers this output
#    automatically.
#  - export_env_lookup.py builds the grid the map-click "Environmental
#    Conditions" panel reads; skip it and clicks just show "Environmental
#    data is not published yet", nothing else breaks.
.\.venv\Scripts\Activate.ps1   # skip if already active in this terminal
python sdm_pipeline\scripts\export_web_rasters.py     # writes web\<dotname>.<suffix>.web.tif
python sdm_pipeline\scripts\export_env_lookup.py      # writes outputs\env_lookup\

docker compose exec app php artisan sdm:publish --dry-run   # preview: every species should show matched
docker compose exec app php artisan sdm:publish             # uploads rasters + env_lookup\, writes species_distribution_models rows

# Optional -- remove the venv once every Python-only step above (model
# weights + raster export) is done. Re-run step 3's `py -m venv .venv` if
# you need it again later.
deactivate
Remove-Item -Recurse -Force .venv
```

Re-run `sdm:publish --force` to re-upload files that already exist on the target disk (e.g. after re-running the two scripts above against an already-published `outputs/` folder, or after a pipeline rerun with updated rasters).

### Regenerating the outputs yourself, instead of downloading them

`fetch_models.py --sdm` only works because someone already ran the pipeline below and uploaded the result to the Hugging Face repo (`BlueSR/HerbaScan_Weights`) -- not GitHub, and not automatic. If you want freshly-computed outputs (new occurrence data, a new/changed species list, or just not relying on someone else's upload), skip `fetch_models.py --sdm` and run the R pipeline yourself:

```powershell
# R + RTools are native Windows installs, NOT part of the Docker stack -- no
# R in docker/app/Dockerfile, no R volume mount, by design: this pipeline
# never talks to Laravel/S3 directly (sdm_pipeline/README.md).
winget install --id RProject.R
winget install --id RProject.Rtools

cd sdm_pipeline
Rscript install_packages.R      # CRAN deps + covsel from GitHub via remotes
Rscript run_pipeline.R          # writes data\env\predictors_full.tif AND outputs\ directly

# Precompute step -- still required, same as the downloaded path: the R
# pipeline's raw output is a 20-48MB-per-layer analytical raster per species
# (and no env-lookup grid at all), neither of which the website reads
# directly. Same root .venv as step 3/the downloaded path above -- create it
# if you're starting from here and skipped that:
if (-not (Test-Path ..\.venv)) { cd ..; py -m venv .venv; .\.venv\Scripts\Activate.ps1; pip install huggingface_hub -r sdm_pipeline\requirements.txt; cd sdm_pipeline } else { ..\.venv\Scripts\Activate.ps1 }
..\.venv\Scripts\python.exe scripts/export_web_rasters.py        # writes web\<dotname>.<suffix>.web.tif
..\.venv\Scripts\python.exe scripts/export_env_lookup.py         # writes outputs\env_lookup\, from the predictors_full.tif just generated
cd ..

docker compose exec app php artisan sdm:publish --dry-run        # preview: every species should show matched
docker compose exec app php artisan sdm:publish                  # or --force if outputs/ was already published once before this rerun
```

This writes straight into `sdm_pipeline\data\env\predictors_full.tif` and `sdm_pipeline\outputs\` on the host -- the exact paths `docker-compose.yml` already bind-mounts read-only into `app` -- so nothing else about the Docker setup changes.

Budget hours, not minutes: ~65 species, CPU/RAM-bound (no GPU benefit), parallelized across half the machine's cores by default -- see `sdm_pipeline/README.md`'s "Running on a bigger machine" before running this on a shared box. Safe to interrupt and resume: stages 07/08 skip any species whose outputs already exist on disk, so a rerun only redoes what didn't finish. Each stage can also run standalone (`Rscript R/04_variable_selection.R`, etc.) to redo just one step without repeating an expensive download or model fit.

Full detail (disk options, the full methodology): [`README.md`&#39;s SDM section](../README.md#species-distribution-models-sdm) and [`sdm_pipeline/README.md`](../sdm_pipeline/README.md).

## WFO (World Flora Online) species data

Feeds species-name resolution (`WfoSpeciesLookupService`, consumed by `PlantSpeciesResolutionService` -- see [`DATAFLOW.md`](DATAFLOW.md) §1 step 6).

**Already automatic for the base/demo setup -- nothing to do here.** `WfoSeeder` ([`database/seeders/DatabaseSeeder.php`](../herbarium_digitisation/database/seeders/DatabaseSeeder.php)) runs first on every `db:seed` (step 5) and imports the small, git-committed, pre-filtered dataset at `herbarium_digitisation/database/data/filtered_Dipterocarpus/` -- it skips itself if `wfo_names` already has rows, so it never clobbers a later full import. Species-name resolution for Dipterocarpus works right after normal seeding, no `fetch_models.py --wfo`, no admin page visit needed.

The rest of this section is only for swapping in the **full, unfiltered** WFO backbone (every genus, not just Dipterocarpus) later, or refreshing it -- not required for first-time setup. No profile and no GPU needed either way. This path IS a manual admin action every time you want to use it (see [`handover/pages/admin-wfo-import.md`](pages/admin-wfo-import.md) for the full page audit):

```powershell
# Only the 3 TSVs wfo:import actually reads, plus metadata.json (~600MB --
# name.tsv alone is "over a million rows"). Same root .venv as step 3/the
# SDM section above, nothing extra to install for this one:
python fetch_models.py --wfo
#    Lands in herbarium_digitisation\storage\app\wfo_plantlist_2026-06\ --
#    already bind-mounted into the Laravel containers, so the admin page
#    (running inside Docker) can read it at that same path.
```

Then: sign in as an admin, go to `/admin/wfo-import`, type the **server-side** directory path (not a file picker -- e.g. `storage/app/wfo_plantlist_2026-06` from the container's point of view) and confirm. That queues `ProcessWfoImportJob`, which filters the backbone down to genus `Dipterocarpus` (hardcoded, no UI option) and does a full truncate-and-reload of `wfo_names`/`wfo_taxa`/`wfo_synonyms` in one transaction. Progress streams over a private Reverb channel if it's up; otherwise just reload the page to see the result in the recent-runs table.

**Gotcha -- the fetch above is NOT enough on its own.** The admin page's own validation (`ProcessWfoImportJob::REQUIRED_FILES`) checks for *five* files in the directory you point it at: `name.tsv`, `taxon.tsv`, `synonym.tsv`, `reference.tsv`, `typematerial.tsv`. `fetch_models.py --wfo` only fetches the first three (plus `metadata.json`, which isn't in that list) -- `wfo:import` never reads `reference.tsv`/`typematerial.tsv`, so the script skips them on purpose, but the controller still requires them to *exist* before it will create the job. Pointing the admin page straight at `fetch_models.py --wfo`'s output directory fails with a form error ("missing files") until you also drop empty or real `reference.tsv`/`typematerial.tsv` files in next to the other four -- e.g. from a full WFO backbone download, or two empty placeholder files if you don't need their content.

## Running the stack: local vs. decoupled mode

Two independent switches. Neither changes the day-to-day commands beyond the flags below.

- **Switch 1 -- which services this machine runs** (`--profile`): the base stack always starts; `id`, `dig` and `herbascan` are opt-in.
- **Switch 2 -- where a running service looks for its neighbours** (which compose files you load): **local** (default) or **decoupled**.

### Local mode (default -- one machine runs everything)

Every service-to-service link uses the Docker service name (`http://iqc:9001`, `http://app:8000`, `seaweedfs:8333`, ...). Nothing in the `.env` files needs a real IP.

```powershell
docker compose up -d                                                    # base stack only
docker compose --profile id up -d                                       # + ai-identification
docker compose --profile dig up -d                                      # + ollama, digitisation-pipeline
docker compose --profile herbascan up -d herbascan-api                  # + HerbaScan
docker compose --profile id --profile dig --profile herbascan up -d     # everything

# Same thing without repeating flags -- once per PowerShell session:
$env:COMPOSE_PROFILES = 'id,dig,herbascan'
docker compose up -d
Remove-Item Env:COMPOSE_PROFILES                                        # back to base stack
```

`--profile` is a flag on `docker compose` itself, before `up`. Naming a service explicitly (`docker compose up -d ai-identification`) starts it with no `--profile` needed. Turning a profile *off* needs an explicit stop -- `up -d` alone leaves already-running containers up: `docker compose stop ai-identification ollama digitisation-pipeline herbascan-api`.

After pulling new code, use `docker compose up --build -d` (not just `up -d`). Containers have no bind-mounted source, so without `--build` they keep running the old image. The six Laravel services share one image, so rebuild them together.

### Decoupled mode (services spread across several machines)

Use this when different teammates run different services on different PCs (for example one runs Laravel, another runs HerbaScan). Load `docker-compose.decoupled.yml` alongside the main file -- it is never valid on its own:

```powershell
docker compose -f docker-compose.yml -f docker-compose.decoupled.yml up -d
docker compose -f docker-compose.yml -f docker-compose.decoupled.yml --profile herbascan up -d herbascan-api

# Once per session instead of repeating -f. On Windows the separator in
# COMPOSE_FILE is a SEMICOLON (a colon, as written in some comments in the compose
# files, makes Compose look for one file named "docker-compose.yml:docker-compose..."):
$env:COMPOSE_FILE = 'docker-compose.yml;docker-compose.decoupled.yml'
Remove-Item Env:COMPOSE_FILE                                            # back to local mode
```

What it changes: the decoupled file replaces the `environment:` block of the Laravel services, `iqc`, `cc`, `digitisation-pipeline` and `herbascan-api`, so the service-name overrides disappear and each container uses the value from **its own `.env`** instead. I checked this against the resolved config on this machine:

| `app` setting                    | Local mode                           | Decoupled mode                                                                 |
| ---------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------ |
| `IQC_SERVICE_URL`                | `http://iqc:9001`                  | whatever `herbarium_digitisation\.env` says (here `http://127.0.0.1:9001`) |
| `CC_SERVICE_URL`                 | `http://cc:9002`                   | from `.env`                                                                  |
| `AWS_ENDPOINT`                   | `http://seaweedfs:8333`            | from `.env`                                                                  |
| `REVERB_HOST`                    | `reverb`                           | from `.env`                                                                  |
| `DB_HOST`, `SEAWEED_FILER_URL` | `pgsql`, `http://seaweedfs:8888` | unchanged (kept on purpose)                                                    |

The same applies to the callback URLs in the other services' `.env` files (`IQC_CALLBACK_URL`, `CC_CALLBACK_URL`, `OCR_CALLBACK_URL`, HerbaScan's `LARAVEL_CALLBACK_URL`).

Before using it:

1. **Put real LAN (or Tailscale) IPs in the `.env` files.** `127.0.0.1` inside a container means the container itself, so the `.env.example` defaults will not work. The repo's `update-ip.ps1` patches every service's `.env` from a table of teammate IPs at the top of the script (`$PhyllisIp`, `$MichaelIp`, `$DamianIp`) and fixed key-to-owner mappings. Those IPs and owners are the original team's: edit them for your machines, and run `powershell -ExecutionPolicy Bypass -File .\update-ip.ps1 -DryRun` first to see what it would change.
2. **Make the machines reachable.** Same LAN or Tailscale, Windows network profile set to Private (`set-network-private.bat` does this), and the published ports (8000, 8080, 8333, 9000-9002, 8001, 8002) allowed through the firewall.
3. **Keep PostgreSQL, SeaweedFS and Ollama next to the services that use them.** Decoupled mode keeps `DB_HOST=pgsql`, so the machine running Laravel runs the database and storage with it.
4. **Create HerbaScan's `.env`** (the optional copy in step 1) and fill in `LARAVEL_CALLBACK_URL` and `LARAVEL_CALLBACK_TOKEN`. Left unset, HerbaScan silently skips its callbacks and the app never receives job results.
5. **Tokens must still match on both sides**, as in step 2. A mismatch shows up as 401 responses on the callback routes.

These are never overridden in either mode, because the *browser* talks to them directly and needs an address it can reach: `APP_URL`, `VITE_REVERB_HOST`, and the image address (`AWS_PUBLIC_ENDPOINT` / `AWS_TEMPORARY_URL`).

Profiles work exactly the same in both modes -- decoupled mode changes *where services look for each other*, not *which services this machine runs*.

I have not run a real two-machine setup on this machine. The table above comes from the resolved config, not from a test across hosts.

- **Demo measurements on the seeded sheets** are separate: they're generated by `DemoLeafMeasurementSeeder` during step 5 and need no GPU, but only for sheets that have an image path (hence `--images` and the CSV in step 3).

## If something doesn't come up

All confirmed live on 2026-10-28:

- **`migrate` fails with "password authentication failed"**: either a stale `herbarium-pgdata` volume from an earlier run with a different password (Postgres only applies `POSTGRES_PASSWORD` when it initializes a *new* empty volume, never on an existing one — see `DEPLOYMENT_HANDBOOK.md`'s "Postgres credentials" section for the fix), or `DOCKER_DB_PASSWORD` in the root `.env` was changed after the volume was already created.
- **`seaweedfs` fails with "ports are not available" on 8333**: something else (often a native `weed.exe`) already holds that port. Stop it first — Docker and native SeaweedFS can't both bind 8333.
- **`docker compose --profile id config` (or `up`) errors "env file ... not found"**: that profile's service needs its own `.env` created from `.env.example` (step 1) — profile-gated services aren't checked at all until their profile is actually activated, so the base stack won't hit this.
- **A generated token looks wrong**: `php artisan key:generate` (no `--show`) and the Laravel-native "paste this into .env" flow assume a `.env` file exists at the app's base path — it doesn't inside the container (only injected as environment variables via `env_file`), so that command errors out there. Always use `--show`/`tinker --execute` and paste by hand, as above.
- **S3 / image errors after changing `AWS_SECRET_ACCESS_KEY`** (`SignatureDoesNotMatch`, `InvalidAccessKeyId`): a container is still running with the old value, because containers only read `.env` when they start. Recreate `seaweedfs` and every Laravel container together (command in step 2b). There is no `s3.json` to edit in Docker; SeaweedFS rebuilds it from `herbarium_digitisation\.env` at each start.
- **Tinker fails with "Writing to directory /var/www/.config/psysh is not allowed"** (confirmed 2026-10-29): the app container runs as `www-data`, whose home is `/var/www`, and that directory isn't writable, so tinker can't save its config. The token command in step 2 already passes `-e HOME=/tmp -e XDG_CONFIG_HOME=/tmp` to avoid it; add the same two flags to any other `docker compose run ... tinker` you try. `key:generate --show` doesn't use tinker, so it isn't affected. See `DOCKER_SETUP_ISSUES.md` issue 16.
- **Realtime updates (Reverb) don't work even in local mode, no decoupled setup involved** (confirmed 2026-11-03): almost always a missing root `.env` -- step 1's `setup-env.ps1` only skips creating a file that already exists, but if you ran the old manual `Copy-Item .env.example .env` commands and skipped the root one because it was marked "optional", `VITE_REVERB_APP_KEY` falls back to compose's `${VITE_REVERB_APP_KEY:-}` default (empty), and an empty value explicitly means "realtime off" (see the comment in `docker-compose.yml` and `docker/app/Dockerfile`). Fix: create the root `.env`, paste in `VITE_REVERB_APP_KEY=<herbarium_digitisation\.env's REVERB_APP_KEY>` (step 2), then `docker compose build app` and `docker compose up -d app` -- a plain restart doesn't pick it up because it's baked into the frontend bundle at image-build time, not read at container start. Browser console logs "Realtime disabled: set VITE_REVERB_APP_KEY to enable Echo/Reverb" when this is the cause.
- **`FileNotFoundError ... seeder_image_mapping.csv` in step 3** (confirmed 2026-11-03): `herbarium_digitisation\app\Console\util\` doesn't exist on a fresh clone (git doesn't track it), and `shutil.copy` doesn't create parent folders. Run `New-Item -ItemType Directory -Force herbarium_digitisation\app\Console\util`, then repeat the download command.
- **`docker` isn't recognised in PowerShell** (confirmed 2026-10-29): a per-user Docker Desktop install puts `docker.exe` in `%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin` without adding it to PATH. Add that folder to your user PATH and open a new terminal.
- **The first `docker compose run ... app` takes 10-20+ minutes**: the `app` image doesn't exist yet, so it builds first (apt packages, `composer install`, `npm ci`, `npm run build` — the frontend stage alone took 13 minutes on this machine). That's a one-off; layers are cached afterwards.
- **`herbascan-api` build fails with `E: Unable to locate package python3.12`, after the build sits for several minutes retrying `apt-get update`** (confirmed 2026-11-23): `../HerBioScan-Segmentation/docker/Dockerfile` installs Python 3.12 from `ppa:deadsnakes/ppa` because Ubuntu 22.04's own repos only ship 3.10 — that PPA is a third-party Launchpad mirror outside this repo's control, and it was confirmed down (`503 Service Unavailable` on every mirror, reproduced directly against the PPA three times). Nothing here can fix an unreachable upstream apt source; check https://launchpad.net/~deadsnakes/+archive/ubuntu/ppa for status and retry `-Profiles herbascan`/`-Full` (or the manual `docker compose --profile herbascan up -d --build herbascan-api`) once it's back.

For everything else — why the base stack needs no native installs, how Postgres credentials are decoupled, what each named volume holds, env-file requirements per profile, model-weight details, and local vs. decoupled networking — see [`DEPLOYMENT_HANDBOOK.md`](DEPLOYMENT_HANDBOOK.md)'s "Detailed Setup Guide".
