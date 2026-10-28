# Docker Quick Start — First-Time Setup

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

# 1. Env files -- copy every .env.example you'll need. The base stack (no
#    profiles) needs the first three; only add the others if you'll use that
#    profile:
Copy-Item .env.example .env                                               # root -- optional but recommended
Copy-Item herbarium_digitisation\.env.example herbarium_digitisation\.env
Copy-Item image_quality_check\.env.example image_quality_check\.env
Copy-Item colour_correction\.env.example colour_correction\.env
Copy-Item ai_service_identification\.env.example ai_service_identification\.env   # only for --profile id
Copy-Item digitisation_pipeline\.env.example digitisation_pipeline\.env           # only for --profile dig

# 2. Generate APP_KEY and the callback tokens. pgsql has to be up first (every
#    Laravel container's entrypoint waits for it before running anything), and
#    plain `key:generate` can't write a .env file that doesn't exist inside the
#    container -- always use --show and paste the result in by hand:
docker compose up -d pgsql
docker compose run --rm --no-deps app php artisan key:generate --show
# -> paste into herbarium_digitisation\.env as APP_KEY=base64:...

docker compose run --rm --no-deps app php artisan tinker --execute="echo implode(PHP_EOL, ['HERBASCAN_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'IQC_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'CC_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'OCR_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'IDENTIFICATION_API_KEY='.bin2hex(random_bytes(32))]);"
# -> paste all five into herbarium_digitisation\.env, AND copy each matching
#    single token into the microservice it belongs to:
#      IQC_CALLBACK_TOKEN            -> image_quality_check\.env
#      CC_CALLBACK_TOKEN             -> colour_correction\.env
#      OCR_CALLBACK_TOKEN            -> digitisation_pipeline\.env      (--profile dig only)
#      IDENTIFICATION_API_KEY        -> ai_service_identification\.env  (--profile id only)
#      HERBASCAN_CALLBACK_TOKEN      -> also paste into root .env (Compose can't read it
#                                        out of herbarium_digitisation\.env for substitution)

# 3. Model weights -- the base stack only needs colour_correction's
#    herbarium_region.pt (~270MB); GPU-profile weights are much bigger, see
#    DEPLOYMENT_HANDBOOK.md before turning those on.
pip install huggingface_hub
python fetch_models.py --check-only   # see what's missing first
python fetch_models.py                # fetch it

# 4. Bring the whole base stack up -- one command correctly orders everything
#    (pgsql -> seaweed-init -> migrate -> app/queue/reverb/scheduler, iqc/cc
#    alongside) via depends_on:
docker compose up -d

# 5. First time only -- seed demo accounts/sheets/thumbnails (skip on every
#    later `up`; db:seed is not safe to re-run, see DEPLOYMENT_HANDBOOK.md):
$env:SEED_DATA='true'; docker compose up migrate; Remove-Item Env:SEED_DATA
```

Done: `http://localhost:8000`, login `test@example.com` / `1234` (or `admin123@gmail.com` / `Admin123!`).

Optional heavier services, once their own `.env` (step 1) and weights are in place:

```powershell
docker compose --profile id up -d              # + ai-identification (CPU by default)
docker compose --profile dig up -d             # + ollama, digitisation-pipeline (GPU required)
docker compose --profile herbascan up -d herbascan-api   # + HerbaScan (sibling ../HerbaScan repo, GPU required)
```

## If something doesn't come up

All confirmed live on 2026-10-28:

- **`migrate` fails with "password authentication failed"**: either a stale `herbarium-pgdata` volume from an earlier run with a different password (Postgres only applies `POSTGRES_PASSWORD` when it initializes a *new* empty volume, never on an existing one — see `DEPLOYMENT_HANDBOOK.md`'s "Postgres credentials" section for the fix), or `DOCKER_DB_PASSWORD` in the root `.env` was changed after the volume was already created.
- **`seaweedfs` fails with "ports are not available" on 8333**: something else (often a native `weed.exe`) already holds that port. Stop it first — Docker and native SeaweedFS can't both bind 8333.
- **`docker compose --profile id config` (or `up`) errors "env file ... not found"**: that profile's service needs its own `.env` created from `.env.example` (step 1) — profile-gated services aren't checked at all until their profile is actually activated, so the base stack won't hit this.
- **A generated token looks wrong**: `php artisan key:generate` (no `--show`) and the Laravel-native "paste this into .env" flow assume a `.env` file exists at the app's base path — it doesn't inside the container (only injected as environment variables via `env_file`), so that command errors out there. Always use `--show`/`tinker --execute` and paste by hand, as above.

For everything else — why the base stack needs no native installs, how Postgres credentials are decoupled, what each named volume holds, env-file requirements per profile, model-weight details, and local vs. decoupled networking — see [`DEPLOYMENT_HANDBOOK.md`](DEPLOYMENT_HANDBOOK.md)'s "Detailed Setup Guide".
