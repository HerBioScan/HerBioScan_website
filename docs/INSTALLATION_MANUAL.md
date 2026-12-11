
# HerBioScan Installation & Deployment Manual

This manual is for whoever is **setting up a copy of this system to run** — a new
teammate, a demo machine, or a deployment — not for using the finished app (see
`docs/USER_MANUAL.md` for that). There are two ways to run the stack; pick one.

> **Naming:** the platform is now called **HerBioScan**. "HerbaScan" survives only as
> the name of the leaf/plant-measurement service (the `herbascan` Docker profile, the
> `-Profiles herbascan` flag, the `HERBASCAN_*` environment keys) — those identifiers
> are unchanged, so use them exactly as written below.

---

## 1. Docker vs. Native — which one do I want?

|                             | Docker                                                                      | Native                                                                                                                  |
| --------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| System installs needed      | Docker Desktop only                                                         | PHP, Composer, Node, PostgreSQL, Python, SeaweedFS binary — each installed and configured by hand                      |
| Consistency across machines | Same image everywhere                                                       | Depends on exactly what's installed on this machine                                                                     |
| Setup effort                | One command                                                                 | One command, but only *after* the system installs above are done                                                      |
| Good for                    | First-time setup, most day-to-day work, sharing a known-working environment | Debugging with an IDE directly attached to PHP/Python, GPU-heavy local work, anyone who'd rather not run Docker Desktop |

**If you're not sure, use Docker.** It's the simpler, more reliable path, and it's what
the rest of this project's documentation assumes by default.

---

## 2. Docker Setup (one command)

**Prerequisite:** Docker Desktop installed and running. Nothing else.

```powershell
.\quickstart.ps1
```

This single command does everything for the base stack: creates every service's `.env`
file, generates `APP_KEY`, generates and propagates every callback/API/Reverb token (no
manual copy-pasting between files), fetches model weights and seed images, brings the
stack up with `docker compose`, and seeds the database the first time only. It's safe
to re-run later — it never regenerates a token or re-seeds a database that already has
data.

Check on it at any time, read-only, no changes made:

```powershell
.\quickstart.ps1 -Status
```

### Variations

Each of these can be combined (e.g. `-Profiles id -SkipImages`):

| Command                                | Adds                                                              | Extra download   |
| --------------------------------------- | ------------------------------------------------------------------ | ------------------ |
| `.\quickstart.ps1`                     | base stack only (`herbarium_digitisation` + `iqc` + `cc`)        | ~2.1GB (seed images) |
| `.\quickstart.ps1 -Profiles id`        | + species identification (`ai-identification`)                   | included above      |
| `.\quickstart.ps1 -Profiles dig`       | + OCR (`digitisation-pipeline`, `ollama`) — GPU required         | included above (GLM-OCR weights come from the default model fetch, see below) |
| `.\quickstart.ps1 -Profiles herbascan` | + HerbaScan (leaf/plant measurements) — GPU required, clones `../HerBioScan-Segmentation/detectron2` if missing | ~18GB |
| `.\quickstart.ps1 -Sdm`                | + species-distribution maps, published after the DB is seeded      | ~13.6GB |
| `.\quickstart.ps1 -Redis`              | + redis container, points cache/session/queue at it                | — |
| `.\quickstart.ps1 -Full`               | everything above at once (`-Profiles id,dig,herbascan -Sdm -Redis`) | ~34GB total |
| `.\quickstart.ps1 -SkipImages`         | skips the ~2.1GB demo image set (homepage gallery stays empty)    | saves ~2.1GB |
| `.\quickstart.ps1 -SkipModels`         | skips model weights + images entirely                             | saves everything above |
| `.\quickstart.ps1 -RotateS3Secret`     | replaces the default SeaweedFS secret before first boot            | — |

Notes:
- `-Profiles dig` needs an NVIDIA GPU. The GLM-OCR weights (`digitisation_pipeline\models\glm-ocr`)
  are fetched for you by `fetch_models.py` as part of the default model fetch, so don't
  pass `-SkipModels` if you want OCR. Ollama's own container pulls `qwen2.5:7b-instruct`
  itself on first start.
- `-Profiles herbascan` needs the sibling `../HerBioScan-Segmentation` repo already cloned; the script
  clones `detectron2` into it for you if missing, but not `HerbaScan` itself.
- `-Profiles herbascan`/`-Full` can fail the `herbascan-api` build with
  `E: Unable to locate package python3.12` after several minutes of apt retries —
  that build pulls Python 3.12 from `ppa:deadsnakes/ppa` (Ubuntu 22.04 ships 3.10
  only), a third-party Launchpad PPA outside this repo's control. Confirmed down
  (`503 Service Unavailable` on every mirror, reproduced directly, 2026-11-23) — not
  fixable locally, just retry the build once the PPA's back up.
- `-Sdm` needs the base stack already seeded (species names have to exist in
  `plant_species` first) — the script runs it after step 5's seed either way.
- `-Redis` is fully optional, off by default, no system install needed (it's just the
  `redis` container either way, native or Docker) — see `README_MASTER.md`'s "Redis
  (optional — cache/session/queue)" section for why it exists.
- `WFO` (World Flora Online) species data and decoupled mode (services split across
  machines) aren't covered by any flag — see `handover/QUICKSTART.md` below.

**For everything this script doesn't cover** — the full manual step-by-step version,
WFO species data, decoupled mode, and a troubleshooting list of every issue actually hit
setting this up — see [`handover/QUICKSTART.md`](../handover/QUICKSTART.md). (Setting up
natively instead? Its sibling doc is [`handover/QUICKSTART-DEV.md`](../handover/QUICKSTART-DEV.md), §3
below — note `dev-quickstart.ps1` deliberately never covers HerbaScan or SDM; use this
script's `-Profiles herbascan`/`-Sdm` or `handover/QUICKSTART.md`'s manual steps instead.)

### Day to day, once set up

```powershell
docker compose up -d              # start everything again after a reboot/stop
docker compose down                # stop everything (keeps data)
start-docker-services.bat          # start/stop + optional Tailscale HTTPS sharing
.\rebuild-docker.ps1               # rebuild images + recreate containers after code changes
```

`rebuild-docker.ps1` flags: `-All` (also rebuild the `id`, `dig` and `herbascan` profiles —
large, GPU stack), `-NoCache` (ignore the layer cache), `-BuildOnly` (build without
restarting containers).

---

## 3. Native Dev Setup

### 3.1 System prerequisites (one-time, manual — not scripted)

Install and configure each of these before touching any script here — this applies
whether you'll run `dev-quickstart.ps1` (§3.2) afterward or do every step below by hand.
This is the condensed version; the exhaustive one (every extension's purpose, every
pitfall actually hit setting this up) is [`README_MASTER.md`](../README_MASTER.md)
sections 1–4.

| Prerequisite | Required version | Where to get it | After installing |
| --- | --- | --- | --- |
| **PHP** | `8.2.35` exactly — not "8.2+" (see the security note below) | [windows.php.net/downloads/releases](https://windows.php.net/downloads/releases/) — x64, **Non Thread Safe** zip | Extract, add the folder to your user **PATH**, open a new terminal, confirm `php -v`. Extensions + upload/memory/timeout limits: `dev-quickstart.ps1` (§3.2) handles these for you automatically — see the detailed steps below only if configuring `php.ini` by hand instead. |
| **Composer** | any current version | [getcomposer.org/download](https://getcomposer.org/download/) | Installer locates your PHP automatically. Confirm `composer -V`. |
| **Node.js + npm** | `20` LTS or newer | [nodejs.org](https://nodejs.org/) (or `winget install -e --id OpenJS.NodeJS.LTS`) | npm installs alongside it. Confirm `node -v` and `npm -v`. |
| **PostgreSQL** | running, with an empty `herbarium_db` database already created | [postgresql.org/download/windows](https://www.postgresql.org/download/windows/) | Set a password for the `postgres` superuser (write it down), keep port `5432`, install **pgAdmin 4** when offered, then create the `herbarium_db` database in it — see the detailed steps below. Runs as a Windows service; starts automatically. |
| **Python** | `3.11` recommended (this repo's `requirements.txt` files also work on `3.10`–`3.13`) | [python.org/downloads/release/python-3119](https://www.python.org/downloads/release/python-3119/) | Tick **"Add python.exe to PATH"** during install — easy to miss, and nothing later works without it. Confirm `python --version`. |

(`dev-quickstart.ps1 -Status` reports this same table's live state — installed version or exactly what's missing — any time after it's first run.)

- **PHP 8.2.35 exactly — not just "8.2+".** PHP shipped a security release on
  2026-10-21 fixing two critical, *unauthenticated remote-code-execution*
  vulnerabilities (CVE-2026-109618, CVE-2026-109619) present in every earlier 8.2.x
  build. Separately, PHP 8.2 itself reaches **end-of-life on 2026-12-31** — no more
  security fixes at all after that date, from anyone, regardless of patch version. Plan
  an upgrade to 8.3/8.4 after that date; 8.2.35 is a safe floor until then, not a
  destination. [Sources: [php-src release notes](https://github.com/php/php-src/releases/tag/php-8.2.35), [isitpatched.com](https://isitpatched.com/php/8.2.35)]

  1. Download the **x64, Non Thread Safe** zip for `8.2.35` from
     [windows.php.net/downloads](https://windows.php.net/downloads/releases/) — or, if
     an XAMPP PHP install already exists at `C:\xampp\php`, check `php -v` first and
     only replace it if it's below `8.2.35`.
  2. Extract it, add the folder to your user **PATH**, open a new terminal, confirm
     with `php -v`.
  3. Steps 3-4 below (extensions + limits) are handled for you by `dev-quickstart.ps1`
     (§3.2) the first time you run it — safe to skip straight to Composer next if
     you're about to run that script anyway. Spelled out here for anyone configuring
     `php.ini` by hand instead, or just wanting to know what it's doing:
     Copy `php.ini-production` to `php.ini` (or edit the one already there) and
     uncomment:
     ```ini
     extension=curl
     extension=fileinfo
     extension=gd
     extension=mbstring
     extension=exif
     extension=openssl
     extension=pdo_pgsql
     extension=pgsql
     extension=zip
     ```
     A stock install ships every extension commented out — `composer install` and the
     app itself won't run without this step.
  4. While you're in `php.ini`, also raise these (stock values are too small for
     high-res specimen photos — only matters for bare `php artisan serve`, which is
     what `start-dev.ps1` runs):
     ```ini
     upload_max_filesize = 500M
     post_max_size       = 500M
     memory_limit        = 1024M
     max_execution_time  = 300
     ```
  5. Close and reopen your terminal. Verify: `php -m` should list every extension
     above, and `composer check-platform-reqs` (once Composer is installed, next)
     should report no problems.

- **Composer** — install from [getcomposer.org](https://getcomposer.org/download/);
  its Windows installer locates your PHP automatically. Verify: `composer -V`.

- **Node.js 20+** and **npm** — install the LTS build from
  [nodejs.org](https://nodejs.org/) (or `winget install -e --id OpenJS.NodeJS.LTS`).
  Verify: `node -v`, `npm -v`.

- **PostgreSQL**, running, with an empty `herbarium_db` database already created:
  1. Install from [postgresql.org/download/windows](https://www.postgresql.org/download/windows/).
     During setup: set a password for the `postgres` superuser (write it down), keep
     the default port `5432`, install **pgAdmin 4** when offered. It installs as a
     Windows service, so it starts automatically on every boot — nothing further to run.
  2. Open pgAdmin 4 → connect to the local server with that password → right-click
     **Databases** → **Create > Database**, name it `herbarium_db`.
  3. Verify it's reachable and the database exists: `psql -U postgres -h 127.0.0.1 -c "\l"`
     should list `herbarium_db` in the output (enter the password from step 1 when
     prompted).
  4. The project's `.env.example` already assumes `127.0.0.1:5432`, user `postgres`,
     password `postgres` — if you set a *different* password in step 1, you'll need to
     edit `herbarium_digitisation\.env`'s `DB_PASSWORD` after `dev-quickstart.ps1`'s env
     step creates that file (§3.2 below), since that's a value only you know.

- **Python 3.11** — install from
  [python.org/downloads](https://www.python.org/downloads/release/python-3119/),
  ticking **"Add python.exe to PATH"** during install (easy to miss, and nothing
  later in this guide will work without it). Used by every microservice's own virtual
  environment, and by the model-fetching script. Verify: `python --version`.

Optional, only if you'll use the matching feature:

- An **NVIDIA GPU** and **Ollama** installed — needed for the OCR/label-extraction
  pipeline (`-Profiles dig`). The GLM-OCR model weights are fetched for you by
  `fetch_models.py` (part of the default model fetch), and `dev-quickstart.ps1` runs the
  `ollama pull` itself; only the GPU and the Ollama install are yours.
- **Git** and, for HerbaScan's detectron2 build, the **MSVC C++ Build Tools** ("Desktop
  development with C++") — needed for leaf measurements (`-Profiles herbascan`). HerbaScan is
  the separate `HerBioScan-Segmentation` repo, expected as a sibling folder
  (`../HerBioScan-Segmentation`); `dev-quickstart.ps1 -Profiles herbascan` clones and sets it up
  (venv, packages, detectron2, ~18GB of weights, `.env`). Without the build tools it skips
  detectron2 and HerbaScan falls back to SAM-HQ leaf masks. A CUDA machine adds `-HerbascanGpu`.

Full detail and the reasoning behind every one of these (why each PHP extension is
needed, the SeaweedFS IPv6 gotcha, every known pitfall) is in
[`README_MASTER.md`](../README_MASTER.md) sections 1–4.

### 3.2 One-command setup (after the prerequisites above)

```powershell
.\dev-quickstart.ps1
```

This is the native equivalent of `quickstart.ps1`, scoped to match what's realistically
automatable without system-level installs. It handles: **`php.ini`** (enables the 9
required extensions and raises `upload_max_filesize`/`post_max_size`/`memory_limit`/
`max_execution_time` to the minimums in §3.1 above — bootstraps `php.ini` itself from
`php.ini-production`/`-development` if none is loaded yet; only ever raises a value,
never lowers one you already set higher by hand), env files, `APP_KEY`, every
callback/API/Reverb token (incl. `HERBASCAN_API_KEY`), **downloading the SeaweedFS binary itself if it isn't already at
`C:\seaweedfs`** (and writing its default `s3.json`), `composer install`/`npm install`,
starting SeaweedFS just long enough to create its storage bucket and push seeded images
to it, running migrations and the first-time seed, fetching model weights and seed
images, setting up a Python virtual environment per microservice (and, per profile,
pulling the Ollama model and setting up HerbaScan — see below) — then, by
default, `update-ip.ps1` (this team's fixed Phyllis/Michael/Damian LAN-IP split) and
`start-dev.ps1` (see 3.3), so one command takes you from a fresh clone to a running
stack. Pass `-SetupOnly` to stop after setup instead — useful for reviewing `.env`
values first, or running `update-ip.ps1`/`start-dev.ps1` yourself with non-default flags.

```powershell
.\dev-quickstart.ps1 -Profiles id,dig     # also set up AI-identification / OCR pipeline, incl. `ollama pull` (+ launch them)
.\dev-quickstart.ps1 -Profiles herbascan  # also clone + set up HerbaScan (add -HerbascanGpu on a CUDA machine)
.\dev-quickstart.ps1 -Redis                # also brings up the redis container + points cache/session/queue at it
.\dev-quickstart.ps1 -Full                 # everything this script can set up: -Profiles id,dig,herbascan -Redis
.\dev-quickstart.ps1 -SkipImages          # skip the ~2.1GB demo image download
.\dev-quickstart.ps1 -SkipModels          # skip model weights + images entirely (HerbaScan's ~18GB too)
.\dev-quickstart.ps1 -SetupOnly           # stop after setup -- don't touch IPs, don't launch anything
.\dev-quickstart.ps1 -Status              # no changes -- just report what's missing/broken
```

`-Full` here matches `quickstart.ps1 -Full` (§2 above) except for SDM, which this script
never covers — use `quickstart.ps1 -Sdm`, or `handover/QUICKSTART.md`'s SDM steps, for that.
It also doesn't imply `-HerbascanGpu`. `-Redis` needs Docker Desktop running (redis has no
native install here); after that, `start-dev.ps1` restarts the container by itself whenever
`.env` points a driver at redis.

**What it deliberately does not do**, matching the prerequisites split above:

- Install PHP/Composer/Node/Python/PostgreSQL (or Git, Ollama, the MSVC build tools)
  themselves — it checks these are present and tells you exactly what's missing, but
  doesn't touch your system install. (`php.ini` itself is the one exception — see below.)
- Provide a GPU — `-Profiles dig` needs an NVIDIA one to actually run the OCR model;
  the script sets up everything else (venv, GLM weights, `ollama pull`).
- Patch around Colour Correction's one-time interactive prompt — its first-ever run
  asks "trust this repository?" in its own window (a `torch.hub` download). Answer `y`
  there once; the script just warns you this is coming rather than silently patching
  the service's source to skip it.

**For everything this script doesn't cover** — the full manual step-by-step version
(every command it runs for you, spelled out), redis, and native-specific
troubleshooting — see [`handover/QUICKSTART-DEV.md`](../handover/QUICKSTART-DEV.md),
the native sibling of [`handover/QUICKSTART.md`](../handover/QUICKSTART.md) (§2 above).

### 3.3 Day to day, once set up

`dev-quickstart.ps1`'s default run already launches everything once (3.2). From then
on, re-running the full setup chain just to relaunch is wasteful (it redoes
`composer install`/`npm install`/`update-ip.ps1` every time, even though all of it is
idempotent) — call `start-dev.ps1` directly instead for every subsequent session:

```powershell
powershell -ExecutionPolicy Bypass -File .\start-dev.ps1
```

Launches every native service in its own window: Laravel, Vite, the queue workers,
Reverb, the scheduler, SeaweedFS, AI identification, IQC, Colour Correction, and
(unless skipped) Ollama and the OCR pipeline. Flags: `-SkipOllama`, `-SkipOcr`,
`-SkipHerbascan`, `-SkipSeaweed`, `-SkipLaravel` (don't start `php artisan serve` —
use this when Apache serves the app on port 8000 instead), `-Redis` (also start the
redis container), `-UsePostgresDocker` (if you're using the Docker Postgres option
instead of a local install), `-HerbascanPath`/`-SeaweedPath` to override their default
locations.

For a lighter footprint (just the website, no AI/OCR services), `start-website.bat`
starts only Laravel, Vite, and SeaweedFS, with a yes/no prompt for Colour Correction and
OCR if their environments already exist.

---

## 4. Where to go next

- **[`handover/QUICKSTART.md`](../handover/QUICKSTART.md)** — the full manual Docker
  walkthrough (every command `quickstart.ps1` runs for you, spelled out), species
  distribution (SDM) setup, WFO species data, decoupled mode, and a troubleshooting
  list of real issues hit setting this up.
- **[`handover/QUICKSTART-DEV.md`](../handover/QUICKSTART-DEV.md)** — its native
  sibling: the full manual walkthrough of everything `dev-quickstart.ps1` automates,
  and native-specific troubleshooting.

`README_MASTER.md` and `handover/DEPLOYMENT_HANDBOOK.md` go deeper still (every
microservice in depth, mobile/LAN access, the database, tests, PDF labels, and the
*why* behind the Docker design). `README_MASTER.md` has been brought in line with this
manual; `handover/DEPLOYMENT_HANDBOOK.md` is a historical log of the Dockerisation work
and may be out of date — where either conflicts with this manual or the two quickstart
docs above, trust those.
