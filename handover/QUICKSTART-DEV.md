# Native Dev Quick Start — First-Time Setup

The native sibling of [`handover/QUICKSTART.md`](../handover/QUICKSTART.md) — same
style, same level of trust (copy-paste in order), but for running every service
directly on this machine instead of in Docker. Every step below is exactly what
[`dev-quickstart.ps1`](../dev-quickstart.ps1) runs for you automatically; read this if
you want to understand or redo any one piece of it by hand.

## Manual version

Copy-paste, in order, from the repo root (PowerShell). **Prerequisites first** — PHP
8.2.35 with its extensions enabled, Composer, Node 20+, PostgreSQL (running, with an
empty `herbarium_db` already created), and Python 3.11 — see
[`docs/INSTALLATION_MANUAL.md`](../docs/INSTALLATION_MANUAL.md) §3.1 for the full install
steps for each, including why the PHP version is pinned. None of that is scripted
anywhere in this repo on purpose: it's a one-time, per-machine system install, not a
project setup step.

`dev-quickstart.ps1` accepts `-Profiles id,dig,herbascan` (`id` = AI identification venv;
`dig` = OCR pipeline venv **plus `ollama pull`** of its LLM; `herbascan` = clone and set up the
HerbaScan repo, see the HerbaScan section below), `-HerbascanGpu` (CUDA torch +
`onnxruntime-gpu` instead of CPU, for `-Profiles herbascan`), `-HerbascanPath` (where that
repo lives; default is the sibling folder `..\HerBioScan-Segmentation`), `-Redis` (brings up
the `redis` container and points `SESSION_DRIVER`/`CACHE_STORE`/`QUEUE_CONNECTION` at it -- see
[`README_MASTER.md`](../README_MASTER.md)'s "Redis (optional — cache/session/queue)"
section; it's the only piece of this native setup that still needs Docker Desktop, since
Redis has no native install path here, only the `docker-compose.yml` container), `-Full`
(shorthand for `-Profiles id,dig,herbascan -Redis` -- everything this script can set up; like
`quickstart.ps1`'s `-Full` except it never covers SDM, see below, and it doesn't imply
`-HerbascanGpu`), `-SkipImages`,
`-SkipModels` (also skips HerbaScan's ~18GB weights), `-SetupOnly`, and `-Status` (read-only). By default it does
everything end to end: setup, then `update-ip.ps1` (this team's fixed Phyllis/Michael/
Damian LAN-IP split -- see that script's own header), then `start-dev.ps1` (opens a window
per service). Pass `-SetupOnly` to stop after setup instead, the way it used to behave
unconditionally -- useful for reviewing `.env` values first, or for running
`update-ip.ps1`/`start-dev.ps1` yourself with non-default flags.

```powershell
# 0. If Docker containers are already running on this machine, stop them first --
#    native SeaweedFS (8333), php artisan serve (8000) and the Docker versions of
#    both publish the same ports and can't share them:
docker compose down

# 1. Env files -- same script as the Docker version, just without -- it only
#    touches the per-service .env files this stack actually uses, and never
#    overwrites one that already exists:
.\setup-env.ps1                              # base stack: herbarium_digitisation + iqc + cc
.\setup-env.ps1 -Profiles id,dig             # add if you'll use AI-identification / OCR
#    (HerbaScan's own .env is written in step 10b below, not here.)

# 1b. OPTIONAL -- redis (needs Docker Desktop running; the container is the only way
#    to get redis here). Start it, THEN flip the drivers -- flipping first makes every
#    request that touches sessions/cache/queue fail with "connection refused".
#    Flipping SESSION_DRIVER logs out everyone currently signed in:
docker compose --profile redis up -d --wait redis
#    -> in herbarium_digitisation\.env set (REDIS_HOST/PORT/CLIENT already default to
#       127.0.0.1 / 6379 / predis in .env.example -- REDIS_CLIENT must stay predis, the
#       native phpredis extension isn't installed):
#         SESSION_DRIVER=redis
#         CACHE_STORE=redis
#         QUEUE_CONNECTION=redis
#    The container has `restart: unless-stopped`, and start-dev.ps1 starts it again by
#    itself whenever those three are set to redis, so there's nothing to repeat per session.

# 2. Composer + npm installs:
cd herbarium_digitisation
composer install
npm install
cd ..

# 3. APP_KEY -- unlike Docker, the .env file already exists on disk here (created
#    by step 1), so the plain command works and writes straight into it:
cd herbarium_digitisation
php artisan key:generate
cd ..

# 4. Callback tokens + Reverb realtime credentials, 9 values in one go (the same
#    nine as Docker's step 2). Native only needs ONE .env written for the app
#    itself (no root/app split like Docker) -- VITE_REVERB_APP_KEY expands from
#    REVERB_APP_KEY automatically via .env.example's
#    `VITE_REVERB_APP_KEY="${REVERB_APP_KEY}"` line, so there's no separate
#    "also paste into root .env" step here:
cd herbarium_digitisation
php artisan tinker --execute="echo implode(PHP_EOL, ['HERBASCAN_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'HERBASCAN_API_KEY='.bin2hex(random_bytes(32)), 'IQC_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'CC_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'OCR_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'IDENTIFICATION_API_KEY='.bin2hex(random_bytes(32)), 'REVERB_APP_ID='.random_int(100000, 999999), 'REVERB_APP_KEY='.bin2hex(random_bytes(20)), 'REVERB_APP_SECRET='.bin2hex(random_bytes(20))]);"
cd ..
# -> paste all nine into herbarium_digitisation\.env, AND copy these out to
#    where else they're needed (same services as Docker, different files):
#      IQC_CALLBACK_TOKEN       -> image_quality_check\.env
#      CC_CALLBACK_TOKEN        -> colour_correction\.env
#      OCR_CALLBACK_TOKEN       -> digitisation_pipeline\.env      (--profile dig only)
#      IDENTIFICATION_API_KEY   -> ai_service_identification\.env  (--profile id only)
#      HERBASCAN_API_KEY        -> <HerbaScan repo>\herbascan\api\.env, same key name
#                                  (HerbaScan only -- see the HerbaScan section below.
#                                  Left empty there, /measure and /resegment fail
#                                  closed with 401)
#      HERBASCAN_CALLBACK_TOKEN -> <HerbaScan repo>\herbascan\api\.env as
#                                  LARAVEL_CALLBACK_TOKEN -- different name there
#                                  (HerbaScan only; unlike Docker there's no root .env
#                                  to paste it into)
#    REVERB_APP_ID/KEY/SECRET stay in herbarium_digitisation\.env only.

# 5. SeaweedFS binary -- download once, it's a plain executable, not a system
#    install. The release also ships weed-volume_windows_amd64.zip and
#    windows_amd64_large_disk.zip variants in the same release -- grab the exact
#    file named windows_amd64.zip, not just anything matching "windows*amd64*zip":
Invoke-WebRequest -Uri ((Invoke-RestMethod "https://api.github.com/repos/seaweedfs/seaweedfs/releases/latest").assets | Where-Object { $_.name -ieq 'windows_amd64.zip' } | Select-Object -First 1 -ExpandProperty browser_download_url) -OutFile "$env:TEMP\weed.zip"
Expand-Archive -Path "$env:TEMP\weed.zip" -DestinationPath "$env:TEMP\weed-extract" -Force
New-Item -ItemType Directory -Force C:\seaweedfs | Out-Null
Copy-Item (Get-ChildItem "$env:TEMP\weed-extract" -Filter weed.exe -Recurse | Select-Object -First 1).FullName C:\seaweedfs\weed.exe
New-Item -ItemType Directory -Force C:\seaweedfs\data | Out-Null

# 5b. Default s3.json -- matches herbarium_digitisation\.env.example's AWS_* defaults.
#    This is the NATIVE equivalent of Docker's auto-regenerated s3.json: here there's
#    no container entrypoint to do it for you on every start, so it's a one-time file:
@'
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
'@ | Set-Content C:\seaweedfs\s3.json
# -> change the secretKey here (and AWS_SECRET_ACCESS_KEY in herbarium_digitisation\.env
#    to match) before anything beyond a local test -- same reasoning as Docker's step 2b.

# 6. Start SeaweedFS -- stays running in its own window; leave it open:
Start-Process -FilePath C:\seaweedfs\weed.exe -ArgumentList @(
    "server", "-filer", "-s3", "-ip.bind=0.0.0.0",
    "-s3.config=C:\seaweedfs\s3.json", "-dir=C:\seaweedfs\data",
    "-volume.port=8081", "-master.port=9333", "-filer.port=8888", "-s3.port=8333",
    "-volume.max=20"
) -WorkingDirectory C:\seaweedfs

# 7. Create its storage bucket (wait a few seconds after step 6 if this errors
#    with a connection refused -- SeaweedFS takes a moment to come up):
cd herbarium_digitisation
php artisan tinker --execute="try { Storage::disk('s3')->getClient()->createBucket(['Bucket' => 'herbarium']); echo 'created'; } catch (\Throwable `$e) { echo str_contains(`$e->getMessage(), 'BucketAlreadyOwnedByYou') || str_contains(`$e->getMessage(), 'BucketAlreadyExists') ? 'exists' : 'FAIL: '.`$e->getMessage(); }"
cd ..

# 8. Model weights -- same fetch_models.py as Docker, same venv approach (one at
#    the repo root, reused by the SDM section further down too):
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install huggingface_hub
python fetch_models.py --check-only   # see what's missing first
python fetch_models.py                # fetch it

#    Seeded specimen images -- REQUIRED for the homepage gallery, thumbnails and
#    the demo leaf measurements (same gotcha as Docker's step 3):
python fetch_models.py --images       # ~2.1 GB: herbarium-sheets + field-photos originals
#    Real digitisation jobs (RealDigitisationJobSeeder, last in db:seed). Only once
#    database\data\real_jobs\jobs.json exists in the repo; without the files the jobs still
#    seed but their images 404 (same as Docker's step 3):
python fetch_models.py --digitisation-samples
New-Item -ItemType Directory -Force herbarium_digitisation\app\Console\util | Out-Null
python -c "from huggingface_hub import hf_hub_download; import shutil; shutil.copy(hf_hub_download('BlueSR/HerbaScan_Weights', 'seeder_image_mapping.csv'), r'herbarium_digitisation\app\Console\util\seeder_image_mapping.csv')"
Test-Path herbarium_digitisation\app\Console\util\seeder_image_mapping.csv   # must print True

# 9. Migrate, push the fetched images into SeaweedFS, then seed -- the same order
#    as docker-compose.yml's `migrate` service. No SEED_DATA env-var gate here
#    (that's a Docker-only safety switch on the `migrate` container) -- db:seed
#    is still not safe to re-run, so only run the last four lines once:
cd herbarium_digitisation
php artisan migrate --force
php artisan storage:migrate-to-s3
php artisan db:seed --force
php -d memory_limit=-1 artisan herbarium:generate-thumbnails
php -d memory_limit=-1 artisan sample:generate-thumbnails
cd ..
```

```powershell
# Check it worked -- should print a number around 500, not 0:
cd herbarium_digitisation
php artisan tinker --execute="echo \App\Models\HerbariumSheets::count();"
cd ..
```

```powershell
# 10. Microservice Python environments -- one venv per service, independent of
#    the root .venv above (that one's for model-fetching + SDM only):
python -m venv image_quality_check\.venv
image_quality_check\.venv\Scripts\python.exe -m pip install -r image_quality_check\requirements.txt

python -m venv colour_correction\.venv
colour_correction\.venv\Scripts\python.exe -m pip install -r colour_correction\requirements.txt
# -- Colour Correction's first-ever run prompts "trust this repository?" in its own
#    window (a torch.hub download) -- answer y there once. It also needs
#    colour_correction\weights\herbarium_region.pt, which fetch_models.py fetched above.

# Optional, only for the profile you're turning on:
python -m venv ai_service_identification\.venv                                    # --Profiles id
ai_service_identification\.venv\Scripts\python.exe -m pip install -r ai_service_identification\requirements.txt

python -m venv digitisation_pipeline\ocr-env                                      # --Profiles dig
digitisation_pipeline\ocr-env\Scripts\python.exe -m pip install -r digitisation_pipeline\requirements.txt
# -- also needs an NVIDIA GPU. The GLM-OCR weights in
#    digitisation_pipeline\models\glm-ocr were already fetched by step 8's plain
#    `python fetch_models.py` -- nothing to place by hand.

# 10a. --Profiles dig only: the Ollama model for the OCR pipeline's LLM pass. Ollama
#    itself must already be installed (https://ollama.com/download/windows); its
#    installer starts the server in the tray, but if it isn't running, start
#    `ollama serve` in another window first. Model name = LLM_MODEL in
#    digitisation_pipeline\.env. (Docker's ollama container fetches the same model from
#    the HF repo instead; a plain pull gives the same model under the same name.)
ollama pull qwen2.5:7b-instruct                                                   # ~4.7 GB

# 10b. --Profiles herbascan only: HerbaScan -- see its own section below the code block.

# 10c. update-ip.ps1 -- patches every service's .env (+ vite.config.ts, + HerbaScan's
#      herbascan\api\.env if that repo is at -HerbascanPath) to this team's fixed
#      Phyllis/Michael/Damian LAN-IP split. dev-quickstart.ps1 runs this automatically
#      by default (skip it with -SetupOnly there instead).
powershell -ExecutionPolicy Bypass -File .\update-ip.ps1

# 11. Launch everything:
powershell -ExecutionPolicy Bypass -File .\start-dev.ps1
# add -SkipOcr -SkipOllama if you didn't set up the dig profile above
```

Done: `http://localhost:8000`, login `test@example.com` / `1234` (or `admin123@gmail.com` / `Admin123!`).

<<<<<<< Updated upstream
## Optional: serve the Laravel backend through Apache/XAMPP instead of `artisan serve`

`php artisan serve` (step 11's Laravel window) is single-worker only on Windows —
`PHP_CLI_SERVER_WORKERS` is a no-op here because PHP's built-in server needs POSIX
`fork()`, which Windows PHP builds don't have (confirmed empirically: workers=1 vs
workers=2 gave identical per-request latency). Under any real concurrent load this
is the bottleneck, not the database or the microservices. There's no native fix for
`artisan serve` itself — only Apache/PHP-FPM or Docker (Linux, where `fork()` exists)
give real concurrency on this machine.

These two edits live in `C:\xampp\apache\conf\...`, **outside this repo** — they
can't be committed, so redo them by hand on each machine that wants this setup:

1. In `C:\xampp\apache\conf\httpd.conf`, add a second `Listen` line next to the
   existing `Listen 80`:
   ```
   Listen 8000
   ```
2. In `C:\xampp\apache\conf\extra\httpd-vhosts.conf`, add a vhost bound to that
   port, pointed at this project's `public/` folder. No `ServerName` on purpose —
   as the only vhost on :8000 it catches every request to that port regardless of
   `Host` header, which matters because the IQC/CC/OCR microservices' callback URLs
   point at a bare IP (`http://<LAN-IP>:8000/api/internal/...`), not a hostname:
   ```apache
   <VirtualHost *:8000>
       DocumentRoot "C:/xampp/htdocs/COS40005_Computing_Technology_Project_A/herbarium_digitisation/public"
       <Directory "C:/xampp/htdocs/COS40005_Computing_Technology_Project_A/herbarium_digitisation/public">
           Options Indexes FollowSymLinks
           AllowOverride All
           Require all granted
       </Directory>
       ErrorLog "logs/herbarium-8000-error.log"
       CustomLog "logs/herbarium-8000-access.log" common
   </VirtualHost>
   ```
3. `"C:/xampp/apache/bin/httpd.exe" -t` to check syntax, then start Apache from the
   XAMPP Control Panel (there's no Windows service here — it only runs via that GUI).
4. Run `start-dev.ps1 -SkipLaravel` instead of plain `start-dev.ps1` — this skips
   launching `artisan serve` (which would otherwise fight Apache for port 8000) and
   starts everything else (Vite, both queue workers, Reverb, scheduler, SeaweedFS,
   the Python microservices) exactly as before. `APP_URL` and the microservices'
   callback URLs stay untouched, since Apache answers on the same `IP:8000` that
   `artisan serve` used to.

Verify with `curl http://<LAN-IP>:8000/up` — should return `200` — and that a real
IQC/CC/OCR job's callback actually lands (check `storage/logs/laravel.log` for the
`/api/internal/.../jobs` hit).

HerbaScan (leaf/plant measurements) and the SDM pipeline (species distribution maps)
are never set up by this doc or by `dev-quickstart.ps1` — both are heavier, GPU-bound,
and not different between Docker and native. Use
=======
The SDM pipeline (species distribution maps) is never set up by this doc or by
`dev-quickstart.ps1` — it's heavy and not different between Docker and native. Use
>>>>>>> Stashed changes
[`handover/QUICKSTART.md`](../handover/QUICKSTART.md)'s **SDM (species distribution
models)** and **WFO (World Flora Online) species data** sections as-is: every command
in them is plain `python`/`Rscript`/`php artisan` already, with nothing Docker-specific
— just run them from this same native checkout instead of `docker compose exec app`.

## HerbaScan (leaf/plant measurements) — `-Profiles herbascan`

HerbaScan is its own repo, `HerBioScan-Segmentation`, expected as a **sibling folder** of
this one (`..\HerBioScan-Segmentation`; every script here — `start-dev.ps1`,
`update-ip.ps1`, `setup-env.ps1`, `quickstart.ps1`, `fetch_models.py`,
`docker-compose.yml` — now uses that same name; override for the native scripts with
`-HerbascanPath`). `dev-quickstart.ps1 -Profiles herbascan` does all of this for you
(prerequisites: git; Python; for detectron2, MSVC "Desktop development with C++" build
tools — without them it skips detectron2 with a warning and HerbaScan falls back to
SAM-HQ leaf masks). Manual equivalent, mirroring that repo's own `QUICKSTART.md`:

```powershell
# 10b. HerbaScan -- from this repo's root.
git clone https://github.com/HerBioScan/HerBioScan-Segmentation.git ..\HerBioScan-Segmentation   # skip if present
cd ..\HerBioScan-Segmentation
python -m venv .venv
.\.venv\Scripts\Activate.ps1

pip install -e ".[dev,cpu]"          # GPU machine: ".[dev,gpu]" instead (pick ONE, never both)
pip install -e ".[ruler_match]"      # CLIP + LightGlue ruler matcher (on in the shipped config)

# GPU only -- plain `pip install torch` is always the CPU wheel. Do this BEFORE detectron2,
# which compiles against whatever torch is installed (match cu128 to `nvidia-smi`):
#   pip uninstall -y torch torchvision torchaudio
#   pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu128
#   python -c "import torch; print(torch.cuda.is_available())"   # must print True

# detectron2 is gitignored/vendored: clone it into the repo root, then build it
# (needs the MSVC C++ Build Tools on Windows):
git clone --depth 1 https://github.com/facebookresearch/detectron2.git detectron2
pip install -e detectron2/ --no-build-isolation

# Weights (~18GB) from Hugging Face -- HerbaScan's own downloader, NOT this repo's
# `fetch_models.py --herbascan` (same files, but that one writes to a path you'd have to match):
herbascan --download-weights
herbascan --check-weights

# herbascan\api\.env -- copy the example and fill it in. The two secrets must equal
# the ones step 4 put in herbarium_digitisation\.env (names differ for the callback token):
Copy-Item herbascan\api\.env.example herbascan\api\.env
#   HERBASCAN_UPLOAD_DIR=<repo>\data\uploads          (create the folders)
#   HERBASCAN_OUTPUT_DIR=<repo>\data\outputs
#   PORT=9000
#   LARAVEL_CALLBACK_URL=http://localhost:8000/api/internal/herbascan/jobs   (update-ip.ps1 swaps in the LAN IP)
#   LARAVEL_CALLBACK_TOKEN=<herbarium_digitisation\.env's HERBASCAN_CALLBACK_TOKEN>
#   HERBASCAN_API_KEY=<herbarium_digitisation\.env's HERBASCAN_API_KEY>
deactivate
cd ..\HerBioScan_website
```

`start-dev.ps1` then launches it in its own window on port 9000 (it activates that repo's
`.venv` itself). A mismatched secret shows up as 401s: on Laravel's callback route
(`LARAVEL_CALLBACK_TOKEN`) or on `/measure`/`/resegment` (`HERBASCAN_API_KEY`) —
`dev-quickstart.ps1 -Status -Profiles herbascan` flags a mismatch.

Heads-up: `update-ip.ps1`'s fixed table points Laravel's `HERBASCAN_SERVICE_URL` at
Damian's machine (`$DamianIp`), not at this one — so a HerbaScan you set up locally only
receives jobs if this machine *is* that address (or you edit the table / that one line).

## If something doesn't come up

- **`composer install` fails with "ext-openssl is missing" (or similar)**:
  `dev-quickstart.ps1` enables the required extensions and bootstraps `php.ini` itself
  (from `php.ini-production`/`-development`) if you don't already have one loaded —
  check `dev-quickstart.ps1 -Status` first, it reports exactly which extensions/limits
  are still missing. If it still won't stick: a machine with both an old XAMPP PHP and
  a newly-installed one can have two `php.ini` files, and the script only edits the one
  `php --ini`'s "Loaded Configuration File" line actually points at — make sure that's
  the PHP on PATH (`php -v`), not a stale second install.
- **"Nothing listening on port 8333" even after step 6**: check the SeaweedFS window
  for an error — most often port 8333/8081/9333/8888 is already in use (a Docker
  SeaweedFS container left running, or a previous native `weed.exe` still alive in the
  background). `Get-Process weed -ErrorAction SilentlyContinue` finds a stray one.
- **"password authentication failed" at step 9**: `DB_PASSWORD` in
  `herbarium_digitisation\.env` doesn't match what you set for the `postgres` user
  during PostgreSQL's install (§3.1) — `.env.example`'s default is `postgres`, which is
  only correct if you used that exact password.
- **Realtime (job-status updates) never arrive, no errors anywhere**: almost always an
  empty `REVERB_APP_KEY` — step 4 generates it, but if that step was skipped or
  `.env` was hand-edited afterward, `VITE_REVERB_APP_KEY` (which expands from it) is
  empty, and the frontend explicitly treats that as "realtime off" by design. Check
  with `dev-quickstart.ps1 -Status`, or the browser console for "Realtime disabled: set
  VITE_REVERB_APP_KEY to enable Echo/Reverb".
- **Colour Correction's window seems to hang on first launch**: it isn't hung — it's
  waiting on the `torch.hub` "trust this repository?" prompt in that same window.
  Answer `y` there; it only asks once per machine.
- **`start-dev.ps1` can't find `weed.exe` / Postgres / a Python venv**: each native
  service window it opens assumes steps 1–10 above already ran in this same checkout —
  it doesn't install anything itself. Re-run the missing step, or use
  `dev-quickstart.ps1 -Status` to see exactly what's missing in one pass.

For the one-command version of everything above, its exact flags, and what it
deliberately doesn't automate, see
[`docs/INSTALLATION_MANUAL.md`](../docs/INSTALLATION_MANUAL.md) §3.2.
