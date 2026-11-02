# Docker Setup — Issues Log

Issues hit while building and starting the Docker stack on this machine (2026-10-25).
Host: Windows 11, Docker Desktop 29.7.2, NVIDIA RTX 5060 (8 GB, `sm_120` / Blackwell).
Compose file: `docker-compose.yml`, run from the repo root.

## Status

| Service | Status |
|---|---|
| `app`, `queue-default`, `queue-identification`, `reverb`, `scheduler` | Running |
| `pgsql`, `seaweedfs`, `iqc` (9001), `cc` (9002) | Running, healthy |
| `ai-identification` (8001, CPU image) | Running, healthy |
| `ollama` (11434) | Running, healthy, `qwen2.5:7b-instruct` created |
| `herbascan-api` (9000) | Running; `/docs` returns 200. All model weights downloaded (issue 9); no real job run yet. |
| Website uploads (`app`, 8000) | Fixed: PHP limit raised to 500M (issue 8). |
| End-to-end run (upload, IQC, HerbaScan, `cc`, OCR) | Works on a 101 MP sheet with the Docker VM at 24 GB (third and fourth walkthroughs): all four stages complete, the results page fills in, and the segmentation crops appear straight away. Server-side broadcasts and browser realtime both work (issue 12). |
| `digitisation-pipeline` (OCR, 8002) | Running, healthy, torch 2.8.0+cu128 on the GPU (issue 4, fixed) |

Seeding (`SEED_DATA=true docker compose up migrate`) has been run once. Do not run it again: the seeders use `insert()`, so a second run duplicates rows.

---

## Changes made

Everything that was changed or created on this machine, in order. Paths are relative to `D:\FYP_App\HerbaScan_App` unless stated.

### Files edited

| # | File | Change | Why |
|---|---|---|---|
| 1 | `herbarium_digitisation/docker/app/Dockerfile` | Both stages: `php:8.2-cli` changed to `php:8.4-cli`. **Dropped before committing:** upstream realigned `composer.lock` to `php ^8.2` and moved the image to `php:8.2.35-cli`, so the 8.4 bump was no longer needed. | Issue 1. Committed on `fix/docker-setup` (pushed). |
| 2 | `herbarium_digitisation/.env` | `DB_PASSWORD` changed to `postgres` | Issue 2. Old file backed up in the Claude scratchpad as `herbarium_digitisation.env.bak`. |
| 2a | `digitisation_pipeline/requirements.txt` | Line 1: `cu121` index changed to `cu128`. `torch`, `torchaudio`, `torchvision` changed from `2.5.1+cu121` / `2.5.1+cu121` / `0.20.1+cu121` to `2.8.0+cu128` / `2.8.0+cu128` / `0.23.0+cu128`. `sympy` changed from `1.13.1` to `1.14.0`. | Issue 4. torch 2.8.0 requires `sympy>=1.13.3`. Committed on `fix/docker-setup` (pushed). The native install uses this file too. |
| 2b | `digitisation_pipeline/Dockerfile` | Updated a comment to name the new torch pin and explain why (cu128, torch >= 2.8) | Issue 4. Comment only. Committed on `fix/docker-setup` (pushed). |
| 2c | `herbarium_digitisation/docker/app/Dockerfile` (second edit) | Added `RUN cp docker/app/uploads.ini /usr/local/etc/php/conf.d/uploads.ini` before the entrypoint `chmod` | Issue 8. The repo's `uploads.ini` was never installed, so PHP kept its 2 MB upload limit. Committed on `fix/docker-setup` (pushed). |
| 2d | `docker-compose.yml` | Added `OCR_CALLBACK_BASE_URL: http://app:8000/api/internal/ocr/jobs` (with a comment) to the `environment:` block of `x-laravel-app`, after `OCR_PIPELINE_URL` | Issue 10. First edit to the compose file. Committed on `fix/docker-setup` (pushed). The file has a second edit in the same block, see 2f. |
| 2e | `herbarium_digitisation/.env` (second edit) | `REVERB_APP_ID` changed from `343368http://192.168.0.110:8001` to `343368`. Backed up first in the Claude scratchpad as `herbarium_digitisation.env.before-reverb.bak`. | Issue 12. A URL had been pasted onto the end of the id. Not in git (`.env` is ignored); teammates with the same typo need the same fix. |
| 2f | `docker-compose.yml` (second edit) | Added `REVERB_HOST: reverb`, `REVERB_PORT: '8080'` and `REVERB_SCHEME: http` (with a comment) to `x-laravel-app`'s `environment:`, and reworded the comment near line 47 so it no longer says `REVERB_HOST` is never overridden | Issue 12. Local mode only: decoupled mode replaces the whole `environment:` block, so it still falls through to `.env`. Committed on `fix/docker-setup` (pushed). |
| 2g | `herbarium_digitisation/docker/app/Dockerfile` (third edit) | Frontend stage: added `ARG VITE_REVERB_APP_KEY=` and `ENV VITE_REVERB_APP_KEY=${VITE_REVERB_APP_KEY}` (with a comment) before `npm run build` | Issue 12. `.env` is not in the build context, so without the key the browser has realtime off. Only the public key is passed; host, port and scheme use the frontend defaults (the page's hostname, 8080, http). Committed on `fix/docker-setup` (pushed). |
| 2h | `docker-compose.yml` (third edit) | Added `build.args` with `VITE_REVERB_APP_KEY: ${VITE_REVERB_APP_KEY:-}` to `x-laravel-app` | Issue 12. Passes the key from the root `.env` into the build. Committed on `fix/docker-setup` (pushed). |
| 2i | `.env.example` (repo root) | Added a `VITE_REVERB_APP_KEY=` entry with a comment | Issue 12. Teammates need to copy `REVERB_APP_KEY` from `herbarium_digitisation/.env` into their root `.env`. Committed on `fix/docker-setup` (pushed). |
| 2j | `docker-compose.yml` (fourth edit) | Added `AWS_PUBLIC_ENDPOINT: ${AWS_PUBLIC_ENDPOINT:-http://localhost:8333}` (with a comment) to `x-laravel-app`'s `environment:`, and extended the comment near line 47 | Issue 13. Local mode only. Default `localhost`; a root `.env` value overrides it for LAN use. Committed on `fix/docker-setup` (pushed). |
| 2k | `.env.example` (repo root, second edit) | Added a commented-out optional `AWS_PUBLIC_ENDPOINT=` entry with an explanation | Issue 13. Committed on `fix/docker-setup` (pushed). |
| 2l | `fetch_models.py` (repo root) and `README_MASTER.md` | `fetch_models.py` gets opt-in `--images` (`herbarium-sheets.zip` + `field-photos.zip`, about 2.1 GB, extracted to `herbarium_digitisation/storage/app/public/`) and `--sdm` (`outputs.zip`, 13.6 GB, extracted to `sdm_pipeline/outputs/`). `--check-only` also reports the three folders. README_MASTER section 5 and the SDM note mention the flags. | Issue 7 follow-up: these were only documented as 'get from a teammate' although the same public HF repo holds them. Tested with `field-photos.zip` only (200 images extracted, second run skipped it); the two large zips were not downloaded. Image extraction and `sdm:publish` inside Docker are not done yet, and `sdm_pipeline/outputs` is not mounted into the `app` container. |
| 2m | `fetch_models.py` and `README_MASTER.md` (second edit) | Added opt-in `--wfo`: downloads `name.tsv`, `taxon.tsv`, `synonym.tsv` and `metadata.json` from `wfo_plantlist_2026-06/` on the HF repo (about 600 MB; `reference.tsv` and `typematerial.tsv` are skipped because `wfo:import` does not read them) into `herbarium_digitisation/storage/app/wfo_plantlist_2026-06/`, which is gitignored and bind-mounted into the Laravel containers. README_MASTER 7.1b names the flag. | Follow-up to 2l. Downloaded here and the sizes matched the HF listing. **Not imported yet:** `php artisan wfo:import storage/app/wfo_plantlist_2026-06` is a full replace of the WFO tables (the database now has a 217-name subset), so it needs the user's go-ahead. |
| 2n | `docker-compose.yml` (x-laravel-app volumes) | Added the read-only bind mount `./sdm_pipeline/outputs:/var/www/sdm_pipeline/outputs:ro` with a comment. | The `app` image had no way to see the SDM outputs, so `sdm:publish` could not run. `.env`'s default `SDM_PIPELINE_OUTPUT_PATH=../sdm_pipeline/outputs` resolves to that path inside the container (`base_path('..')` is `/var/www`), so no `.env` change was needed. |

### Files created

| # | File | Contents | Why |
|---|---|---|---|
| 3 | `.env` (repo root, gitignored) | `HERBASCAN_CALLBACK_TOKEN`, copied from `herbarium_digitisation/.env` | Compose needs it for `herbascan-api` (see `.env.example`). |
| 3a | `.env` (repo root, gitignored), second edit | Added `VITE_REVERB_APP_KEY=<the value of REVERB_APP_KEY>`. Backed up before the edit as `root.env.before-vite.bak` in the Claude scratchpad. | Issue 12. This is Reverb's public key, the same one the browser sends; the secret was not copied. |
| 4 | `handover/DOCKER_SETUP_ISSUES.md` | This file | Record of issues and changes. Created in `D:\FYP_App`, then moved into `handover/` (not yet committed). |
| 4a | `HerbaScan/weights/` (about 8.4 GB added) | `acd/`, `pcd/`, `landmarks/`, `samhq/`, `herbarium_rulers/` downloaded from Hugging Face (`BlueSR/HerbaScan_Weights`) | Issue 9. These were missing; the folder is gitignored. |
| 4b | Scratch files in the Claude scratchpad (outside the repo) | A Playwright install (`e2e_walk/`), `walk.js` (the E2E walkthrough), `dbg.js` (a debug script), `monitor.sh` (samples VM RAM, per-container RAM and VRAM every ~3 s into `usage.csv`) and the run logs `walk*.log` | Issues 8, 10, 11. Throwaway; nothing was added to the repo or to `node_modules` there. Safe to delete. |
| 4c | `C:\Users\User\.wslconfig` (outside the repo) | `[wsl2]` with `memory=24GB` and `swap=8GB` | Issue 11. **Written by the user.** It is a per-machine file that is not in the repo, so anyone running this stack with full-size scans has to create it themselves (see issue 11, 'Setup requirement'). Raises the Docker VM from 15.9 GB RAM / 4 GB swap (the WSL2 default of half the host's 31.8 GB) to 24 GB / 8 GB. |
| 4d | Root `HerbaScan_App/.env` (gitignored, local only) | Added `AWS_PUBLIC_ENDPOINT=http://100.98.254.14:8333` (this machine's Tailscale address) | Issue 13, 'Tailscale'. Per-machine: anyone opening the site from another device must set this to an address that device can reach. Delete the line to go back to `localhost:8333`. **Superseded by issue 15:** the value is now `https://<machine>.<tailnet>.ts.net:8443`. |

### Docker images built or loaded

| # | Image | How |
|---|---|---|
| 5 | `herbascan_app-app`, `herbascan_app-cc`, `herbascan_app-iqc` | `docker compose build app iqc cc` (`app` and `cc` re-run after the Dockerfile fix). `app` was rebuilt a third time with the `uploads.ini` fix (issue 8); the queue, reverb, scheduler and migrate services share that image. |
| 6 | `ai-service-identification:cpu`, `herbascan_app-ollama` | `docker compose --profile id --profile dig build ai-identification ollama digitisation-pipeline` (stopped partway, see 7) |
| 7 | `herbascan_app-digitisation-pipeline` | `docker compose --profile dig build digitisation-pipeline` (resumed from cache). Built twice: first with the original cu121 pins (crashed on the GPU, issue 4), then rebuilt with cu128 torch (row 16). |
| 8 | `herbascan:latest` | `docker load -i D:\FYP_App\HerbaScan\herbascan-latest.tar` (loaded instead of compiling Detectron2) |
| 9 | `hello-world`, `alpine` | Pulled by test commands (GPU check, and the volume fix in 12). Safe to delete with `docker rmi`. |

### Docker state changed

| # | Action | Command or detail |
|---|---|---|
| 10 | Started the core stack | `docker compose up -d` (failed at `migrate` the first time, issue 2; re-run after the `.env` change) |
| 11 | Seeded the database, once | `SEED_DATA=true docker compose up migrate` (sheets and field photos skipped, no `originals/`) |
| 12 | Deleted the partial model file in the `ollama-data` volume | `hf-stage/qwen2.5-7b-instruct/qwen2.5-7b-instruct-q4_k_m.gguf` (807 MB, truncated); Ollama then re-downloaded it (issue 3) |
| 13 | Started the heavy services | `docker compose --profile id --profile dig --profile herbascan up -d ai-identification ollama digitisation-pipeline herbascan-api` |
| 14 | Stopped `digitisation-pipeline` | It crashed at startup with the cu121 image (issue 4) |
| 15a | Ran a throwaway test container (removed on exit) | Swapped torch to cu128 inside a copy of the OCR image and loaded GLM-OCR; tried 2.7.1 (failed) and 2.8.0 (worked). Nothing in the repo or image changed. |
| 16 | Rebuilt the OCR image and restarted it | `docker compose --profile dig build digitisation-pipeline`, then `docker compose --profile dig up -d digitisation-pipeline`. The image is now 13.9 GB (was 11.1 GB). Healthy; `/docs` returns 200. |
| 15 | Killed two leftover build processes | `docker.exe` and `docker-compose.exe` (PIDs 21764, 24968) after stopping a background build |
| 17 | Started Docker Desktop | It had stopped (daemon unreachable). The stack came back up on its own through the containers' restart policy. |
| 18 | Downloaded the HerbaScan weights | One-off container: `cd HerbaScan/docker; docker compose run --rm --no-deps --entrypoint herbascan herbascan-cli --download-weights`. Exited 0; `--check-weights` reports "All weights present" (issue 9). |
| 19 | Rebuilt `app` and recreated the stack | `docker compose build app`, then `docker compose up -d`. `migrate` ran again without `SEED_DATA`, so nothing was re-seeded. PHP now reports `upload_max_filesize=500M`, `post_max_size=500M`, `memory_limit=1024M` (issue 8). |
| 20 | Ran the E2E walkthrough against `localhost:8000` | Logged in as the seeded `test@example.com` and uploaded sheets, which creates job rows and uploaded files in the Docker DB and SeaweedFS. The first run (a 554x798 test image) was stopped part-way and may have left an unsubmitted upload. Result: see the end-to-end result at the bottom (issues 8, 10, 11, 12). |
| 21 | Recreated the Laravel services after the compose edit (2d) | `docker compose up -d` recreated `migrate`, `app`, `queue-default`, `queue-identification`, `reverb` and `scheduler`. `cc`, `digitisation-pipeline` and `herbascan-api` were not touched. `migrate` ran again without `SEED_DATA`. Verified inside `app`: `config('services.ocr_pipeline.callback_base_url')` returns `http://app:8000/api/internal/ocr/jobs`. |
| 22 | Second E2E walkthrough with RAM/VRAM logging | Same 101 MP sheet as row 20, plus `monitor.sh` running alongside. Creates another job and uploaded files. Result: see the end-to-end section at the bottom. |
| 23 | Applied the new memory limit | Stopped Docker Desktop, ran `wsl --shutdown`, started Docker Desktop again. All containers stopped and came back on their own (restart policy). Verified: `docker info` reports 25,199,558,656 bytes (about 23.5 GiB) and the VM shows `MemTotal` 24,608,944 kB and `SwapTotal` 8,388,608 kB. The models in Ollama, OCR and HerbaScan reload on first use. |
| 24 | Third E2E walkthrough with RAM/VRAM logging | Same 101 MP sheet, run after row 23 and after all containers reported healthy. Creates another job and uploaded files. `usage2.csv` in the scratchpad holds the samples. Result: see the third walkthrough at the bottom. |
| 25 | Recreated the Laravel services for the Reverb fix | `docker compose up -d` after edits 2e and 2f. This also recreated `seaweedfs` and `seaweed-init` (its data is in the named volume `herbascan_app_seaweed-data`, which was kept). Verified: inside `app`, `REVERB_HOST=reverb`, `REVERB_APP_ID=343368`, `REVERB_PORT=8080`; a signed test event posted to `http://reverb:8080/apps/343368/events` returned HTTP 200. |
| 26 | Fourth E2E walkthrough with usage logging | Same 101 MP sheet, to check that broadcasts stop failing and the crops appear without the delay. Result: see the fourth walkthrough at the bottom. |
| 27 | Rebuilt the `app` image with the Reverb key in the frontend bundle | `docker compose build app` (runs `npm run build` again). The queue, reverb, scheduler and migrate services share this image. Result: see issue 12 (verified in a headless browser). |
| 28 | Recreated the Laravel services for the thumbnail fix | `docker compose up -d` after edit 2j. Verified: a signed link generated inside `app` now has the host `localhost:8333`. Result: see issue 13. |
| 29 | Recreated the Laravel services for the Tailscale address | `docker compose up -d` after edit 4d. Verified: a signed link generated inside `app` now starts with `http://100.98.254.14:8333/herbarium/`; ports 8000, 8080 and 8333 answer on that address from this machine. Not tested from a second device. |
| 30 | Seeded specimen images and thumbnails | `python fetch_models.py --images` (500 sheets, 2.0 GB, and 200 field photos, 85 MB, extracted to the gitignored `herbarium_digitisation/storage/app/public/`), then inside `app`: `storage:migrate-to-s3` (700 copied, 7 already there, 0 failed), `herbarium:generate-thumbnails` (500 sheets and 200 photos, 0 errors, all DB rows linked) and `sample:generate-thumbnails` (191 already existed). **`db:seed` was not re-run**: the database already held the 500 sheets and 200 photos with their paths (only the files and thumbnail paths were missing), and re-seeding would duplicate rows. Verified: a signed link for a sheet thumbnail returns 200 `image/jpeg` from `100.98.254.14:8333`. **Browser check (headless Chromium, via `http://100.98.254.14:8000`):** dashboard 5 of 5 images loaded from port 8333; `/species` 10 of 10; `/species/1` shows the sheet image and WFO synonyms (3 of 3 images); `/history` 3 of 3; `/map` shows 128 markers and clicking a lone marker loads its specimen images (3 of 3); no failed image requests and no broken images on any page. `/plantdetail`, `/stats`, `/labels`, `/species-distribution` and `/manual-annotation` loaded with no images to check. The species-distribution map layers need the SDM outputs, which are not loaded. The full WFO list (row 31) and the SDM outputs (row 32) were loaded afterwards. |
| 31 | Imported the full WFO plant list | `fetch_models.py --wfo`, then inside `app`: `php artisan wfo:import storage/app/wfo_plantlist_2026-06` (about 82 s, one transaction). It replaced the 217-name subset: `wfo_names` 1,663,770, `wfo_taxa` 454,688, `wfo_synonyms` 1,026,322. Only the three WFO tables reference each other, so the `TRUNCATE ... CASCADE` touched nothing else. Spot check: *Dipterocarpus acutangulus*, *affinis* and *alatus* are in `wfo_names` with authors. The species-name cross-check on the website was not exercised. |
| 32 | Downloaded, mounted and published the SDM outputs | `python fetch_models.py --sdm` (`outputs.zip`, 13.6 GB; the Hugging Face cache was pointed at `D:` with `HF_HOME` because `C:` had only 14 GB free, and was deleted afterwards) extracted 9 species folders (14 GB, 414 `.tif`, 45 `.json`) into the gitignored `sdm_pipeline/outputs/`. Then `docker compose up -d` (picks up edit 2n) and, inside `app`, `php artisan sdm:publish` (9 scanned, 9 published, 0 unmatched, 0 failed). Database: `species_distribution_models` 9, `species_future_projections` 405. Verified in headless Chromium at `/species-distribution`: the page loads, the *Dipterocarpus crinitus* current-climate suitability raster draws with occurrence points, and its `.tif` returns 200. Not checked: future projections, the other 8 species, and clicking the map for environmental conditions (needs `Rscript`, which is not in the `app` image; that lookup will fail in Docker). One console error `TypeError: Failed to fetch` came from the sidebar script; not investigated. |

### Deliberately not changed

- Git `safe.directory`: `git` still reports "dubious ownership" in `HerbaScan_App`.
- `docker-compose.yml`: only one edit (row 2d, the OCR callback variable). The Postgres password is still hardcoded to `postgres`.
- `docker/ollama/entrypoint.sh`: not edited. It still skips the download if a partial file exists.

---

## 1. App image failed to build: PHP version too old — FIXED (upstream fix used instead)

- **Symptom:** `docker compose build app` failed at `composer install`:
  `symfony/clock v8.1.9 requires php >=8.4.1 -> your php version (8.2.35) does not satisfy that requirement.`
- **Cause:** `herbarium_digitisation/composer.lock` pins Symfony 8.x, which needs PHP >= 8.4.1. `herbarium_digitisation/docker/app/Dockerfile` used `php:8.2-cli`. (`composer.json` allows `^8.2`, so a local PHP 8.2 would also hit this.)
- **Fix applied:** both stages of that Dockerfile changed from `php:8.2-cli` to `php:8.4-cli`.
- **Follow-up (resolved):** I did not commit the 8.4 change. Upstream commit `52d792f` ("align composer lock with patched PHP 8.2.35") fixed the cause, and the merged `herbarium_digitisation/docker/app/Dockerfile` uses `php:8.2.35-cli`. The app image built and ran with it.

## 2. `migrate` failed: Postgres password mismatch — FIXED PROPERLY (2026-10-28, superseding the earlier workaround)

- **Symptom:** `SQLSTATE[08006] ... FATAL: password authentication failed for user "postgres"`.
- **Cause:** `docker-compose.yml` hardcoded `POSTGRES_PASSWORD: postgres` for the `pgsql` service, while `herbarium_digitisation/.env`'s `DB_PASSWORD` is scoped to a *native* Postgres install and will usually hold a different password — one shared `.env` file, two different real passwords depending on which mode (native vs. Docker) is running.
- **Original fix (workaround, since superseded):** set `DB_PASSWORD=postgres` in `herbarium_digitisation/.env` to match the hardcoded container password. Side effect: broke native (non-Docker) Postgres unless it also used `postgres` as its password, or the `.env` had to be flipped back and forth between modes.
- **Proper fix now applied**, following the "cleaner alternative" sketched above but not done at the time: `docker-compose.yml`'s `x-laravel-app` environment block now overrides `DB_DATABASE`/`DB_USERNAME`/`DB_PASSWORD` (not just `DB_HOST`/`DB_PORT` as before) for every Laravel container, and both `pgsql`'s `POSTGRES_PASSWORD` and `digitisation-pipeline`'s `PG_DSN` read the same `DOCKER_DB_PASSWORD` variable (root `.env`, defaults to `postgres` if unset). Docker's Postgres credentials are now fully self-contained and never read from `herbarium_digitisation/.env` at all — that file's `DB_*` values are free to hold your native Postgres password without affecting the Docker stack, and vice versa. Verified via `docker compose config` (and `docker compose --profile dig config` for `PG_DSN`): both resolve to the container's real credentials regardless of what `herbarium_digitisation/.env`'s own `DB_PASSWORD` says.
- **Setup note:** only change `DOCKER_DB_PASSWORD` in the root `.env` if you want a non-default password for the Docker Postgres container; leaving it unset is fine (defaults to `postgres`).
- **Follow-up, hardened further (2026-10-29):** the "proper fix" above still left `DB_CONNECTION` itself unoverridden — it relied on `herbarium_digitisation/.env.example` defaulting to `pgsql`. That default actually reverted to Laravel's stock `mysql` scaffold value during a merge the very same day (caught and refixed in commit `096a793`), which would have broken the Docker stack again (mysql driver pointed at the `pgsql` container) even with everything else above in place. `docker-compose.yml`'s `x-laravel-app` environment block now also hardcodes `DB_CONNECTION: pgsql`, so Docker's DB connection no longer depends on `.env`/`.env.example` getting that one value right at all — confirmed via `docker compose config`, all six `DB_*` keys resolve correctly regardless of what `herbarium_digitisation/.env` says. Lesson: prefer hardcoding in `docker-compose.yml` over relying on a template default staying correct — templates drift, overrides don't.

## 3. Ollama restart loop: truncated model download — FIXED

- **Symptom:** `ollama` in `Restarting (1)`; logs: `Error: tensor "blk.3.ffn_gate.weight" offset+size (836250016) exceeds file size (807547576)`.
- **Cause:** `docker/ollama/entrypoint.sh` downloads the 4.7 GB GGUF straight to its final filename and only checks `[ ! -f ...gguf ]`. The first download stopped at about 807 MB, the file existed, so every restart skipped the download and `ollama create` failed on the partial file.
- **Fix applied:** deleted the partial GGUF from the `ollama-data` volume and restarted. It re-downloaded fully (4,683,073,952 bytes) and `ollama list` now shows `qwen2.5:7b-instruct`.
- **Hardening suggestion:** download to `*.part` and `mv` it on success (or check the size), so an interrupted download can't poison the volume.

## 4. OCR service crashes at startup: PyTorch has no kernels for the GPU — FIXED

- **Symptom:** `digitisation-pipeline` exits during GLM-OCR load:
  - `NVIDIA GeForce RTX 5060 with CUDA capability sm_120 is not compatible with the current PyTorch installation. The current PyTorch install supports CUDA capabilities sm_50 ... sm_90.`
  - `RuntimeError: CUDA error: no kernel image is available for execution on the device` (in bitsandbytes 4-bit quantization)
  - then `Application startup failed. Exiting.`
- **Cause:** `digitisation_pipeline/requirements.txt` pins `torch==2.5.1+cu121`, `torchvision==0.20.1+cu121`, `torchaudio==2.5.1+cu121`. The `cu121` build has no `sm_120` kernels. Blackwell cards (RTX 50-series) need a CUDA 12.8 build (`cu128`; torch 2.8.0 or newer works with the pinned `transformers`, 2.7.x does not).
- **Test result (throwaway container, nothing in the repo or image changed):** swapped torch inside a copy of the OCR image and ran the service's own `load_glm()` (4-bit + LoRA adapter) plus one short generation on the RTX 5060.

  | torch (cu128) | Result |
  |---|---|
  | 2.7.1 (torchvision 0.22.1, torchaudio 2.7.1) | **Fails.** `transformers 5.10.0` crashes on import: `No module named 'torch.distributed.checkpoint.hf_storage'`. It imports that module for torch >= 2.7, but the module is missing in 2.7.x. |
  | 2.8.0 (torchvision 0.23.0, torchaudio 2.8.0) | **Works.** `pip check` clean; `sm_120` in the arch list; GLM-OCR loads in 18 s using 0.97 GB VRAM; generation runs. |

  `transformers 5.10.0`, `bitsandbytes 0.48.2`, `peft 0.21.2` and `accelerate 1.13.0` all worked unchanged. The generated text on a blank test image was gibberish, which only shows the kernels run. OCR accuracy on real sheets is not checked.
- **Fix applied:** in `digitisation_pipeline/requirements.txt`, line 1 now uses the `cu128` index, torch/torchaudio/torchvision are `2.8.0+cu128` / `2.8.0+cu128` / `0.23.0+cu128`, and `sympy` is `1.14.0`. The `sympy` bump was needed because the first rebuild failed with `ResolutionImpossible`: `sympy==1.13.1` conflicts with torch 2.8.0 (`sympy>=1.13.3`). The earlier test had not shown this because `pip install torch` upgraded `sympy` silently. Do not use torch 2.7.x.
- **Result:** the rebuilt image starts, `/docs` returns 200, the container reports healthy, and `torch.cuda.is_available()` is `True` with `sm_120` in the arch list. GLM-OCR is loaded on the GPU (about 2.2 GB VRAM in use).
- **Still unchecked:** whether teammates' native installs work with the new pins. OCR accuracy was checked on one real sheet only (see the end-to-end section): the label text was read correctly and the species was corrected to *Dipterocarpus acutangulus*. One sheet is not a measurement of accuracy.
- **Reference:** the `herbascan` image already uses torch `2.10.0+cu128` with `sm_120` in its arch list (verified in the running container).

## 5. Missing local files — OPEN (data, not Docker)

- `herbarium_digitisation/storage/app/public/herbarium-sheets/originals/` and `field-photos/originals/` do not exist. Seeding printed "No files found ... skipping herbarium sheets / field photos", so the gallery and recent-species grid are empty. Source: a teammate, or the `BlueSR/HerbaScan_Weights` Hugging Face repo (`herbarium-sheets.zip`, `field-photos.zip`).
- `digitisation_pipeline/resources/taxonomy/wfo_names.csv` is missing. OCR logs "Taxonomy cross-check disabled". See README_MASTER §7.1b (WFO plant list from Zenodo).
- `HerbaScan/herbascan/api/.env` does not exist. It is optional (`required: false` in compose); `herbascan-api` runs with the environment values compose provides.

## 6. Image and disk sizes larger than expected — INFO

| Image | Size |
|---|---|
| `herbascan:latest` | 20.1 GB |
| `herbascan_app-digitisation-pipeline` | 13.9 GB (was 11.1 GB before the cu128 rebuild) |
| `herbascan_app-ollama` | 6.29 GB |
| `herbascan_app-cc` | 3.03 GB |
| `ai-service-identification:cpu` | 2.32 GB |
| `herbascan_app-app` | 2.31 GB |
| `herbascan_app-iqc` | 568 MB |

- Docker reported 45 GB of images plus about 20 GB of build cache. Run `docker builder prune` to reclaim the cache.
- `C:` (Docker's disk image) dropped to about 82 GB free. Docker's disk image grows but does not shrink without `Optimize-VHD`.
- `HerbaScan/herbascan-latest.tar` (6.6 GB) can be deleted now that it is loaded.
- The Ollama model volume holds a second copy of the model (GGUF in `hf-stage/` plus the created blob), about 9 GB total.

## 7. Notes and risks — INFO

- **GPU sharing:** `ollama`, `digitisation-pipeline` and `herbascan-api` each reserve the single 8 GB GPU. Running them together may run out of VRAM. Measured in the second walkthrough: VRAM peaked at 7,780 of 8,151 MiB (Ollama's model plus HerbaScan), with more than 7,000 MiB used for about 43 samples (about 3 min). It did not run out, but the margin was small.
- **`ai-identification` runs on CPU** (`RUNTIME` defaults to `cpu`). For GPU: `RUNTIME=gpu docker compose -f docker-compose.yml -f docker-compose.gpu.yml ...` from `ai_service_identification/`, per its README.
- **Root `.env` was created** with `HERBASCAN_CALLBACK_TOKEN` copied from `herbarium_digitisation/.env`, as `.env.example` instructs. It is gitignored.
- **Git:** `git` commands in this folder fail with "dubious ownership" (folder owned by a different Windows account). Not changed. Fix with `git config --global --add safe.directory D:/FYP_App/HerbaScan_App` if needed.
- **Interrupted builds:** stopping a background `docker compose build` from the Claude Code task manager left the `docker.exe` / `docker-compose.exe` processes running. They had to be killed by PID.
## 8. Website rejects sheet uploads: PHP upload limit never applied — FIXED

- **Found by:** the E2E walkthrough (Playwright, `localhost:8000`). After a file was picked, the page stayed on "Waiting for validation" and `Next Step` never appeared.
- **Symptom:** `POST /digitisation` returned `422`, and the page showed "The files.0 failed to upload." The test file was a 5.2 MB scan (`public/sample/0/1.jpg`, 8736x11648).
- **Cause:** the repo has `herbarium_digitisation/docker/app/uploads.ini` (500M upload and post limits, 1024M memory), but nothing references it. The Dockerfile never copied it in, so the container ran PHP's defaults: `upload_max_filesize=2M`, `post_max_size=8M`, `memory_limit=128M`. Any real herbarium scan fails.
- **Fix applied:** `herbarium_digitisation/docker/app/Dockerfile` now runs `cp docker/app/uploads.ini /usr/local/etc/php/conf.d/uploads.ini`. The `app` image was rebuilt and the stack recreated. Verified inside the container: 500M / 500M / 1024M.
- **Follow-up:** commit that change. The `uploads.ini` comment says Laravel validation caps most routes at 50 MB per file, so the 500M limit mainly serves the admin zip import.
- **Result of the walkthrough:** the upload now works. The run found three more problems (issues 10, 11 and 12); see the end-to-end result at the bottom of this file.

## 9. HerbaScan weights missing, and the API does not download them — FIXED (weights), OPEN (API behaviour)

- **Symptom:** `HerbaScan/weights/` held only `ruler_classifier`, `segmentation`, `binarizer` and two `.joblib` files. The detection models (`acd`, `pcd`, `landmarks`), `samhq` and the ruler reference set (`herbarium_rulers`) were missing. `handover/DEPLOYMENT_HANDBOOK.md` (line 346) also flags this.
- **Cause:** the weights are gitignored and were not in the image tarball. The CLI (`herbascan.py`) downloads missing weights on start (`pipeline.py` lines 554-561, through `ModelManager.ensure_weights()`). The API does not: `herbascan/api/runner.py` builds `LeafMachinePipeline` directly, and nothing under `herbascan/api/` calls `ensure_weights`. The Dockerfile comment and `docs/GETTING-STARTED.md` say weights download on first use, which is only true for the CLI. This comes from reading the code; I did not run a job to confirm the API failure.
- **Fix applied:** downloaded everything with the CLI in a one-off container (row 18). `--check-weights` now lists every required file as present. The `weights/` folder is a bind mount, so `herbascan-api` sees the files without a restart.
- **Nine retry errors** (`Name or service not known`) appeared in the download log, most likely a network drop when Docker Desktop restarted. The downloader resumed and finished. `herbarium_rulers/ruler_crops_normalized/` has 984 files; `--check-weights` does not cover that folder, so a few missing reference crops cannot be ruled out.
- **Not tested:** a real measurement job through `herbascan-api`.
- **Where the tarball came from:** `HerbaScan/herbascan-latest.tar` was exported in an earlier session when the repo was copied (DEPLOYMENT_HANDBOOK.md lines 340-344). The handbook does not say who built the image or from which commit.


## 10. OCR results never reach the website: callback goes to `localhost:8000` — FIXED

- **Found by:** the E2E walkthrough (job `9a359569-4101-48ba-8d42-29f4d679df8e`). The job's `ocr_status` stayed `queued` and `ocr_completed_at` stayed null, although the OCR service did run the job.
- **Symptom (OCR container log):** `OCR callback failed for job ...: HTTPConnectionPool(host='localhost', port=8000): ... Connection refused` for `/api/internal/ocr/jobs/<id>/status`.
- **Cause:** Laravel sends the OCR service a `callback_base_url` with every job. `DigitisationController::resolveOcrCallbackBaseUrl()` (line 1293) uses `config('services.ocr_pipeline.callback_base_url')`, which reads the env var `OCR_CALLBACK_BASE_URL`. That variable is not set in the `app` container, so Laravel falls back to `$request->root()`, which is `http://localhost:8000` when the site is opened in a browser on this machine. The OCR service prefers the per-job value over its own `OCR_CALLBACK_URL=http://app:8000/api/internal/ocr/jobs`. Inside the OCR container `localhost` is the container itself, so the callback is refused.
- **Fix applied (change row 2d):** added `OCR_CALLBACK_BASE_URL: http://app:8000/api/internal/ocr/jobs` to the `environment:` block of `x-laravel-app` in `docker-compose.yml`, next to `OCR_PIPELINE_URL`, then recreated the Laravel services (row 21). The config value inside the container is correct. **Verified by the second walkthrough (row 22):** OCR completed in 27 s, the callback reached the site (`ocr_status` = `completed`, no callback errors in the OCR log), and the extracted fields show on the results page.

## 11. Colour correction killed for running out of memory — FIXED (needs a larger Docker VM)

- **Found by:** the same E2E job. `cc_status` stayed `running` and `corrected_images_count` stayed 0.
- **Evidence:** Docker events show an `oom` event and `die` with exit code 137 for the `cc` container at 01:03:56, about 20 s after it accepted the job. The container restarted (restart policy `unless-stopped`), so the job was lost and never reported back. The log also shows `DecompressionBombWarning: Image size (101756928 pixels)`: the test sheet is 101 MP.
- **Cause (measured in the second walkthrough, row 22):** `cc` itself needs about 8.5-9.7 GB of RAM to process a 101 MP sheet on the CPU. Peak was 8,462 MiB in the container stats, and the kernel log (`dmesg` in the Docker VM) shows `Out of memory: Killed process (uvicorn) ... anon-rss:8508680kB` and a second kill at `anon-rss:9712048kB`. The Docker VM has about 15.9 GB and the other services already use about 6 GB when idle, so `cc` plus the rest does not fit. There are no per-container limits (`memlimit=0`), so the kernel picks the biggest process. The kill happened again on the second run, 12 s after the job was submitted, so it is reproducible with this sheet.
- **Impact:** with all four stages enabled, a full-size scan can lose colour correction. HerbaScan finished anyway because it does not depend on `cc`.
- **Setup requirement (not in the repo):** the memory cap is a setting on each machine, so every machine that runs the full stack on real scans must create it once. Create `C:\Users\<you>\.wslconfig` with:

  ```ini
  [wsl2]
  memory=24GB
  swap=8GB
  ```

  Then run `wsl --shutdown` and start Docker Desktop again. Pick `memory` to suit the host: it must leave enough for Windows (this host has 31.8 GB, so 24 GB leaves about 8 GB). Check the result with `docker info --format '{{.MemTotal}}'`. Without the file, WSL2 gives Docker half the host's RAM, which is too little for `cc` on a 101 MP sheet. Worth adding to the README setup steps.
- **Mitigation applied (change rows 4c and 23):** the user created `.wslconfig` (I did not write it), which raised the Docker VM from 15.9 GB to 24 GB RAM and from 4 GB to 8 GB swap (the host has 31.8 GB, so about 8 GB is left for Windows). **Verified by the third walkthrough (row 24):** `cc` completed in about 28 s and peaked at 12,984 MiB, so it needs about 13 GB for a 101 MP sheet; the VM peaked at 21.4 GB of 24 GB. The other options remain: stop other services while `cc` runs, downscale the image inside `cc` before processing (needs a code change in `colour_correction/`), or turn colour correction off in the admin pipeline settings. A smaller scan was not tried.

## 12. Realtime updates fail: `.env` points Reverb at a LAN IP and has a malformed app id — FIXED (server and browser)

- **Symptom:** `queue-default` shows `DigitisationJobStatusUpdated ... 10s FAIL` for every status change; failures pile up in `failed_jobs`. Each failure holds the worker for 10 s, which probably delays other queued work: after HerbaScan finishes, its leaf and bud crops take about 85 s to appear (see the third walkthrough). The sidebar shows `Laravel Backend`, `Vite Dev Server` and `Reverb WebSocket` as offline.
- **Exception:** `BroadcastException: Pusher error: cURL error 28: Connection timed out after 10002 milliseconds ... for http://192.168.0.110:8080/apps/343368http://192.168.0.110:8001/events`.
- **Cause:** `herbarium_digitisation/.env` has `REVERB_HOST=192.168.0.110` (another machine's address; compose deliberately does not override it, see the comment at `docker-compose.yml` line 47) and line 54 reads `REVERB_APP_ID=343368http://192.168.0.110:8001`, which looks like a URL pasted onto the end of the id. The browser also logs "Realtime disabled: set VITE_REVERB_APP_KEY to enable Echo/Reverb" (the Vite value is baked in at build time).
- **Impact:** the page falls back to polling and the walkthrough still worked. Live updates and the broadcast queue did not, and each failed broadcast held the single queue worker for 10 s, which delayed the segmentation crops by about 85 s.
- **Fix applied (change rows 2e, 2f, 25):** `REVERB_APP_ID` in `.env` is now `343368`, and `docker-compose.yml` sets `REVERB_HOST=reverb`, `REVERB_PORT=8080`, `REVERB_SCHEME=http` for the Laravel services. **Verified by the fourth walkthrough:** broadcasts complete in milliseconds, no new `failed_jobs`, and the crops appear straight away.
- **Browser realtime enabled (change rows 2g, 2h, 2i, 3a, 27):** the browser's Reverb settings are fixed when the frontend is built, and `.dockerignore` excludes `.env`, so the console used to show "Realtime disabled: set VITE_REVERB_APP_KEY" and pages polled instead. The Dockerfile now takes `VITE_REVERB_APP_KEY` as a build argument, compose passes it from the root `.env`, and the `app` image was rebuilt. Only Reverb's public key is passed; host, port and scheme use the frontend defaults (the page's own hostname, 8080, http), so it works on `localhost` and, as far as the defaults go, on a LAN address too (not tested on a LAN address).
- **Verified in a headless browser after the rebuild:** `window.Echo` exists and its state is `connected`; the WebSocket `ws://localhost:8080/app/...` opens and gets `pusher:connection_established`; `/broadcasting/auth` returns 200 for `private-notifications.user.1`; `subscription_succeeded` arrives; no "Realtime disabled" warning. A test `NotificationUpdated` event sent from the server (empty payload, nothing stored) ran on the queue in 3.7 ms and reached the open page about 10 s after load (02:00:06). I did not check the other realtime pages (jobs list, mobile scan, identification, WFO import) one by one.
- **Per-page check (headless browser, 2026-10-26):**

  | Page | Channels subscribed (all auth 200) | Result |
  |---|---|---|
  | Jobs list (`/job`) | `notifications.user.1`, `digitisation.user.1` | A test `NotificationUpdated` sent from the server arrived live |
  | Digitisation, "Upload from phone" dialog (`/digitisation`) | `notifications.user.1`, then `mobile-scan.user.1` once the dialog is opened | A test `MobileScanStatusUpdated` (3 photos) changed the dialog text from "Waiting for phone to connect..." to "Phone connected - 3 photos taken" |
  | Identification (`/identification`) | `notifications.user.1` only | The `identification.user.<id>` channel was not subscribed on page load; it may only subscribe once a prediction is started. Not tested further. |
  | Admin WFO import (`/admin/wfo-import`, as `admin123@gmail.com`) | `notifications.user.2`, `wfo-import.admin.2` | Subscribed; no import was run, so no event was received |

  No page logged "Realtime disabled" or "Echo is not initialized".
- **Full job with the jobs page open in a second tab:** while a real job ran (about 4 min), the observer tab received **17 `DigitisationJobStatusUpdated` and 2 `NotificationUpdated` pushes**, the first within about a second of submit and the last (`status: completed`) at the end of the job. The job list then showed the new run as READY. The jobs page still polls its API every 4 s while anything is active (88 requests in this run), so realtime adds an immediate refresh on top of the polling and does not replace it.
- **Phone upload link:** the QR code in the dialog points to `http://localhost:8000/scan?...`, because the link is built from the address the page was opened on. A phone cannot reach `localhost` on the PC. Open the site by the PC's LAN address to get a link a phone can use; I did not test a real phone.
- **Teammates:** copy `REVERB_APP_KEY` from `herbarium_digitisation/.env` into the root `.env` as `VITE_REVERB_APP_KEY` (documented in `.env.example`), then `docker compose build app`. Without it the build still works but realtime is off.
- **Other services:** only the `app` image was rebuilt and recreated. `queue-default`, `queue-identification`, `reverb`, `scheduler` and `migrate` still run images built before this change; they do not serve the frontend, so nothing differs, and a full `docker compose build` would rebuild them with the key too.
- The 58 old `failed_jobs` rows can be cleared with `php artisan queue:flush` if wanted.
- **Not fixed.** I did not edit `.env` for this.

## End-to-end walkthrough result (2026-10-26)

Run against `http://localhost:8000` with a headless Chromium script as `test@example.com`, using `public/sample/0/1.jpg` (8736x11648, 101 MP). The script is in the Claude scratchpad, not the repo.

| Step | Result |
|---|---|
| Log in | Works |
| Upload (page) | Fails with the 2 MB default (issue 8); works after the fix |
| Image quality check (`iqc`) | Passed in about 8 s |
| Submit (`Next Step`) | Works; the job was created |
| HerbaScan (`herbascan-api`, GPU) | Completed all 10 stages in about 5 min; measurements imported; the outputs endpoint returned 200 |
| Colour correction (`cc`) | Killed for running out of memory, never finished (issue 11) |
| OCR (`digitisation-pipeline`) | Ran, but the result never reached the website (issue 10) |
| Browser errors | No uncaught page errors |

Not checked: the content of the HerbaScan measurements (units and conversion factor came back null in the outputs response; I did not look into whether the ruler was detected), the OCR text itself, and the final results page. Earlier test data: the first run with the small 554x798 image created an unsubmitted upload in the DB.

### Second walkthrough, 2026-10-26 (after the OCR callback fix and the `app` rebuild)

Same sheet (`public/sample/0/1.jpg`, 101 MP) and script as above, with `monitor.sh` sampling every few seconds from 09:14:23 to 09:21:35 local time (107 samples). The script was stopped after about 4 minutes because `cc` had died and would never finish; the final state was then read from the API. Job `7e80b83f-ec1e-4035-875f-0b1d9e73be1b`.

| Step | Result |
|---|---|
| Upload, IQC, submit | Works; Next Step was enabled after about 15 s |
| OCR (`digitisation-pipeline`) | **Completed in 27 s; the result reached the site** (issue 10 fixed) |
| HerbaScan | Completed in 3 min 39 s, 7 leaf measurements and 2 bud components imported |
| Colour correction (`cc`) | **OOM-killed again** about 12 s after submit; status stays `running`, 0 corrected images (issue 11) |
| Results page | Shows the sheet image, the extracted details and a measurements table in cm and cm2 with leaf and bud crops |

What the page shows (one sheet, read by eye):
- **OCR text:** the label was read correctly: "SARAWAK FORESTRY CORPORATION", collector, date 28 April 2010, family Dipterocarpaceae, vernacular name "Keruing beludu", locality "Sungain Sut, Kapit" (the sheet appears to say "Sungai Sut"). The raw species line was "Diptero carpus acutangulus ! PA 3/11"; the LLM check corrected it to "Dipterocarpus acutangulus", and the page shows species, genus, family, vernacular name, country (Malaysia) and region (Sarawak).
- **Measurements:** the API returns `units` and `conversion_factor` as null, but the page shows cm values, so the ruler appears to have been used. I did not confirm how the page gets the unit.
- **Not reviewed:** the page says one sheet's segmentation is not reviewed (normal for a new job). I did not check the quality of the leaf or bud masks. The two "bud" crops look hairy and may be misclassified leaf parts; I did not verify that.
- **Thumbnails:** the OCR API's `preview_url` points to `http://192.168.0.110:8333/...` (the LAN IP in `.env`), which is not reachable from here. The page still shows the sheet through `http://localhost:8000/.../preview`.

**RAM and VRAM during the run** (VM total 15,908 MiB, GPU 8,151 MiB; per-process VRAM is not reported on this Windows card, so VRAM is a total):

| Measure | Value | When |
|---|---|---|
| VM RAM used at the start (all services idle) | 5,910 MiB | 09:14:23 |
| Peak VM RAM used | 15,430 MiB (478 MiB available), just as `cc` was killed | 09:15:01 |
| Lowest VM RAM available, second dip | 599 MiB | 09:18:05 |
| Peak `cc` | 8,462 MiB, then killed | 09:14:55 |
| Peak OCR service | 1,888 MiB | 09:14:51 |
| Peak `herbascan-api` | 8,936 MiB | 09:18:22 |
| Peak Ollama | 4,698 MiB | 09:15:17 |
| `ai-identification` | about 2,000-2,560 MiB, steady | whole run |
| Queue workers together | about 100 MiB | whole run |
| VRAM idle | about 320 MiB | before the job |
| Peak VRAM | 7,780 MiB (of 8,151) | 09:15:29 |
| VRAM after HerbaScan finished | about 570-680 MiB | from 09:18:30 |

How it unfolded: `cc` and OCR both started at submit. `cc` grew to 8.4 GB and was killed at about 09:14:59 (the container restarted at that time) when the VM ran out of RAM. OCR then ran and loaded Ollama's model (VRAM jumped from about 320 MiB to 7,290 MiB). HerbaScan loaded its models next and grew to 8.9 GB RAM; the VM dropped to 599 MiB free at 09:18:05, so HerbaScan was close to being killed too. HerbaScan alone peaks near 9 GB on this sheet.

The full samples are in `usage.csv` in the Claude scratchpad (`e2e_walk/`), next to `monitor.sh`.

### Third walkthrough (2026-10-26, VM at 24 GB RAM / 8 GB swap)

Same 101 MP sheet and script, started after the Docker VM was restarted with the new `.wslconfig` (rows 4c, 23, 24) and after every container reported healthy. Job `dc2f3d46-1793-477a-9dd4-734b8adf180a`. `monitor.sh` sampled from 09:36:20 to about 09:41 local time (68 samples, `usage2.csv`).

| Step | Result |
|---|---|
| Upload, IQC, submit | Works; Next Step was enabled after about 13 s |
| Colour correction (`cc`) | **Completed in about 28 s** (09:36:45 to 09:37:13), 1 corrected image. The container did not restart (restart count 0) and the VM kernel log has no OOM kills. The page shows an Original / Colour Corrected toggle and a Compare button. |
| OCR | Completed in 27 s; same extracted details as the second run (species *Dipterocarpus acutangulus*, family Dipterocarpaceae, vernacular name Keruing beludu, Malaysia, Sarawak) |
| HerbaScan | Completed in 4 min 04 s; 7 measurements, identical values to the second run (for example the first leaf 17.41 cm2, perimeter 22.09 cm) |
| Browser errors | No uncaught page errors |

All four pipeline stages (IQC, colour correction, OCR, HerbaScan) now finish on a full-size sheet through the website. Issue 11 is resolved by the larger VM.

**Leaf and bud crops appear about 85 s late.** Right after the job reported `completed`, the outputs endpoint returned 0 segmentation artifacts and `sheets_total` 0, and the results page said "No leaf components matched the selected image". They showed up at 01:42:15 UTC, about 85 s after HerbaScan's final callback (01:40:49): `PersistSegmentedArtifactsJob` and `IngestSegmentationComponentsJob` ran then, and the API then returned 7 leaf crops and 2 plant components. The second run showed the same 84 s gap, and the first run's outputs read 0 too. The delay is likely the single `queue-default` worker being busy with the failing Reverb broadcast jobs, each of which waits 10 s before failing (issue 12). I first inferred this from the queue log; the fourth walkthrough, after fixing issue 12, showed no delay. Anyone checking the page straight after completion will see no crops for about a minute and a half.

**RAM and VRAM during the third run** (VM total 24,032 MiB, GPU 8,151 MiB):

| Measure | Value | When |
|---|---|---|
| VM RAM used at the start (services idle, models partly loaded) | 7,155 MiB | 09:36:20 |
| Peak VM RAM used | 21,390 MiB (2,642 MiB available at the lowest) | 09:37:02 |
| Peak `cc` | 12,984 MiB (about 12.7 GiB) | 09:37:02 |
| Peak OCR service | 3,640 MiB | 09:36:53 |
| Peak `herbascan-api` | 8,916 MiB | 09:40:45 |
| Peak Ollama | 4,746 MiB | 09:36:20 |
| `ai-identification` peak | 3,679 MiB | 09:36:53 |
| Peak VRAM | 7,795 MiB of 8,151 | 09:37:19 |
| Swap used afterwards | about 1.5 GB of 8 GB | after the run |

So `cc` really needs about 13 GB for a 101 MP sheet, more than the 8.5-9.7 GB it had reached before it was killed on the smaller VM. With the other services running, the VM peaked at 21.4 GB of 24 GB. A 16 GB VM cannot run this; 24 GB works with about 2.6 GB to spare. A larger scan or a second job at the same time could still run out. VRAM again came within about 350 MiB of the card's limit.

### Fourth walkthrough (2026-10-26, after the Reverb fix)

Same 101 MP sheet and script, Docker VM at 24 GB, started after the Laravel services were recreated with the Reverb settings (rows 2e, 2f, 25). Job `27d8138a-836b-4f7e-9b91-4f126b709d7d`. `monitor.sh` samples are in `usage3.csv`.

| Check | Result |
|---|---|
| Status broadcasts (`DigitisationJobStatusUpdated`, `NotificationUpdated`) | **No failures.** Each now runs in 3-30 ms and ends `DONE`; before the fix each ended `10s FAIL`. |
| `failed_jobs` rows | 58 before the run, 58 after: no new failures. The 58 old rows are still in the table (not deleted). |
| Leaf and bud crops | **Present on the first read.** `PersistSegmentedArtifactsJob` and `IngestSegmentationComponentsJob` ran at 01:52:03-05, within seconds of HerbaScan's final callback, and the outputs call 4 s later already returned 7 leaf crops, 2 plant components and `sheets_total` 1. The earlier 85 s delay is gone, which supports the queue-blocking explanation for it. |
| Upload, IQC, colour correction, OCR, HerbaScan | All completed. OCR finished in about 34 s, colour correction in about 80 s (28 s last time), HerbaScan in about 4 min 30 s |
| Browser errors | No uncaught page errors |
| `cc` restarts / OOM kills | 0 / 0 |

Memory on this run (VM total 24,032 MiB): VM RAM peaked at 22,294 MiB with a low of 1,738 MiB available (09:48:53); `cc` peaked at 10,823 MiB, `herbascan-api` at 9,358 MiB, OCR at 3,321 MiB, Ollama at 4,534 MiB; VRAM peaked at 7,773 of 8,151 MiB. About 4 GB of the 8 GB swap was in use afterwards (1.5 GB after the third run), so the VM is leaning on swap on repeated runs; that probably explains the slower colour correction. The VM has no more headroom than before, and repeated runs back to back are tighter than a single run.

## 13. Thumbnails use the LAN IP and do not load — FIXED

- **Symptom:** on the jobs page (`/job`) the preview area of every job card was blank. The OCR API's `preview_url` for the sheet image started with `http://192.168.0.110:8333/herbarium/digitisation/thumbnails/...`.
- **Cause (confirmed in the code):** the app signs image links for the browser with a custom S3 disk (`PublicSigningS3Adapter`), using `AWS_PUBLIC_ENDPOINT`, falling back to `AWS_TEMPORARY_URL`. `herbarium_digitisation/.env` has `AWS_TEMPORARY_URL=http://192.168.0.110:8333` (another machine's address), and compose never set `AWS_PUBLIC_ENDPOINT`, so every signed link pointed there and the browser could not reach it. The app's own storage calls were fine (`AWS_ENDPOINT` is overridden to `seaweedfs:8333`). The link has to be signed for the same host the browser asks, because SeaweedFS checks the signature against the Host header, so swapping the host afterwards would not work.
- **Fix applied (change rows 2j, 2k, 28):** `docker-compose.yml` sets `AWS_PUBLIC_ENDPOINT` to `${AWS_PUBLIC_ENDPOINT:-http://localhost:8333}` for the Laravel services. The default is `localhost`, which works when the browser runs on the same machine as Docker. `.env` and `herbarium_digitisation/.env` were not changed.
- **Verified (headless browser, `/job`):** 6 of 6 thumbnail images loaded from `localhost:8333` at 400 px wide, all 18 requests to port 8333 returned 200 `image/jpeg`, and the job cards show the sheet previews. I did not check the thumbnails on other pages (species, labels, annotation, history) or the older seeded jobs.
- **LAN use:** if other devices open the site, set `AWS_PUBLIC_ENDPOINT=http://<this machine's LAN IP>:8333` in the root `.env` and run `docker compose up -d`; `localhost` would point at each device itself. Port 8333 is already published by the `seaweedfs` service. Not tested from another device.
- **Tailscale (this machine):** root `.env` now has `AWS_PUBLIC_ENDPOINT=http://100.98.254.14:8333` (gitignored, local only; the `.env` change is not in the branch). Services were recreated with `docker compose up -d`. Checked from this machine: `100.98.254.14` answers on 8000 (app, 302), 8333 (SeaweedFS, 403 without credentials) and 8080 (Reverb, 404 on `/`), and a signed URL from the app now starts with `http://100.98.254.14:8333/herbarium/`. Not yet opened from a second device. Side effect: on this machine `localhost` pages no longer get working thumbnails, because links are signed for the Tailscale address only; use `http://100.98.254.14:8000` here too. The browser's realtime connection follows the page hostname (port 8080), so it needs no extra setting.

## 14. Pushing to GitHub: older local copy merged with the latest upstream — DONE

- **Starting point:** local `HerbaScan_App` `dev-branch` was 15 commits behind `origin/dev-branch` (`PhyllisYong/COS40005_Computing_Technology_Project_A`). Three of my five edited files had also been changed upstream.
- **What I did:** created `fix/docker-setup` from `dev-branch`, committed my fixes in two commits (`eb42c88` OCR cu128 torch, `4d12d76` Docker end-to-end fixes), merged `origin/dev-branch` into it (`b102b68`, no conflicts), added this log (`810528e`), and fast-forwarded the local `dev-branch` to `origin/dev-branch`. The branch is pushed as `fix/docker-setup`. A first pull request was opened and then closed; **a new pull request into `dev-branch` still has to be opened** (GitHub link: `https://github.com/PhyllisYong/COS40005_Computing_Technology_Project_A/compare/dev-branch...fix/docker-setup`).
- **History rewrite (co-author trailers removed):** the first three commits had an automatic `Co-Authored-By` trailer. They were rewritten and force-pushed, so the SHAs changed (`06ef35e`→`eb42c88`, `7f6ce23`→`4d12d76`, `ae118fc`→`b102b68`, `35badc6`→`810528e`). The file contents did not change. Any other clone that still has the old branch must run `git fetch origin` and `git reset --hard origin/fix/docker-setup`; pulling or syncing it merges the old commits back in (this happened once and needed a second force-push). The old SHAs stay reachable by hash on GitHub (and in the closed PR) until GitHub cleans them up.
- **The PHP 8.4 edit was dropped** (issue 1): upstream's own fix makes it unnecessary.
- **`HerbaScan` repo (`DamianCWQ/HerbaScan`):** I made no tracked edits. `master` was fast-forwarded to `419397c`. The unrelated local `.gitignore` edit (`*.tar`) is still uncommitted and was not touched. The `herbascan:latest` image is still the old prebuilt one, and the weights downloaded earlier may be stale against upstream's new download logic; re-run `--download-weights` after rebuilding or when convenient.
- **New behaviour from upstream that I had to account for:**
  - Several services now run as non-root users (`www-data` for the app, `appuser` for OCR, `cc` and others). `uploads.ini` is still installed because my `RUN cp` runs before the `USER www-data` line.
  - The `id` profile now requires `ai_service_identification/.env`. README_MASTER lists it as setup step 7, but the compose comment still calls it optional. I created it locally from `.env.example` with an empty `IDENTIFICATION_API_KEY` (auth off); it is gitignored.
  - The SeaweedFS filer port 8888 is now bound to `127.0.0.1`.
- **Re-verification on the merged code:** rebuilt `app`, `iqc`, `cc`, `ai-identification` and `digitisation-pipeline`, then the queue, reverb, scheduler and migrate images. All services healthy. A 101 MP sheet through the website completed all four stages (IQC, colour correction, OCR, HerbaScan, job `6f00cb2a-7a5d-4a9c-8276-1b8b331c1104`), `cc` did not restart, and the 7 leaf crops and 2 plant components were present on the first read. Browser realtime was still connected (auth 200) and the job-page thumbnails still loaded (24 of 24 requests returned 200). Not re-tested: the phone-upload dialog, identification, admin WFO import, and image sizes after the rebuild (`app` is now 3.64 GB; it was 2.31 GB).
- **Still local only (not in git):** the root `.env` with `HERBASCAN_CALLBACK_TOKEN` and `VITE_REVERB_APP_KEY`, `ai_service_identification/.env`, `herbarium_digitisation/.env` edits (`DB_PASSWORD`, `REVERB_APP_ID`), and the Windows `.wslconfig` (setup requirement in issue 11). Teammates need the equivalents; the first two are documented in `.env.example`.

## 15. Other devices need to open the site over Tailscale, with HTTPS — DONE (desktop browser only)

- **Goal:** let devices on the tailnet browse the site and submit jobs. First done over plain HTTP at the Tailscale IP (issue 13, 'Tailscale'; a real job ran through `http://100.98.254.14:8000`), then moved to HTTPS on the machine's `.ts.net` name. Setup steps are in `README_MASTER.md`, 'Sharing the Docker site over Tailscale (HTTPS)'.
- **Changes (uncommitted):**
  - `docker/app/Dockerfile` and `docker-compose.yml`: new optional build args `VITE_REVERB_HOST`, `VITE_REVERB_PORT`, `VITE_REVERB_SCHEME`, baked into the frontend (the compose default is an empty string).
  - `resources/js/bootstrap.ts`: `??` changed to `||` for those three values, because an unset build arg arrives as `""`, which `??` does not replace (host would have been empty and the port `0`).
  - `bootstrap/app.php`: `trustProxies` is called only when `TRUSTED_PROXIES` is set (opt-in; unset keeps the default of trusting nothing), so Laravel follows `X-Forwarded-Proto` from Tailscale Serve. HTTPS is not forced, so the plain-HTTP route still works. `herbarium_digitisation/.env.example` documents it (commented out).
  - `.env.example`: documents the three variables.
  - Local, gitignored: root `.env` (https `AWS_PUBLIC_ENDPOINT`, `VITE_REVERB_*`), `herbarium_digitisation/.env` (`APP_URL=https://desktop-o9o9dg8.taile23182.ts.net`, `TRUSTED_PROXIES=*`), and `tailscale serve` 443→8000, 8443→8333, 10000→8080.
- **Needed first:** HTTPS Certificates enabled in the Tailscale admin console (DNS page).
- **Verified (headless Chromium on this machine, both routes):** login, pages and a job-results page with 13 images load with no broken images and no 4xx/5xx; the browser opens `wss://desktop-o9o9dg8.taile23182.ts.net:10000`; signed requests to `:8443` succeed. The same `TypeError: Failed to fetch` appears in the console on both routes (not investigated).
- **Not tested:** a second real device; a job submitted through the https name (only the earlier plain-HTTP job); the phone-scan QR on the new address.
- **Side effect:** the plain-HTTP address still answers, but its image links and WebSocket use the `.ts.net` name too, so a device needs Tailscale DNS (MagicDNS) for either route. One build bakes in one address.
- **Access control:** the PC is shared, so the tailnet policy should replace the default allow-all grant with a grant that lets the other users reach only tcp 443, 8443 and 10000 (examples in the README section). The ACL does not restrict LAN access to the Docker ports; that needs a Windows Firewall rule.
- **Tailscale client:** this machine was on 1.102.2 when checked (29 Oct). The 'Tailworm' Tailscale SSH flaw is fixed in 1.104.4; `RunSSH` is `false` here, so the SSH server is not exposed, but the client should be updated.

## 16. First-time setup: `tinker` cannot write its config, `docker` not on PATH — FIXED (docs) (2026-10-29)

Found while following `QUICKSTART.md` on a second machine (Windows 11, Docker Desktop 29.9.2, per-user install).

- **Symptom:** the QUICKSTART step 2 token command (`docker compose run --rm --no-deps app php artisan tinker --execute=...`) printed the Postgres-ready and `public/storage` lines, then failed with `In ConfigPaths.php line 456: Writing to directory /var/www/.config/psysh is not allowed.` No tokens were printed.
- **Cause:** the `app` image now runs as `www-data` (see issue 14). Its home directory `/var/www` is not writable by that user, and tinker (PsySH) tries to create `~/.config/psysh` on start. `key:generate --show` does not start tinker, so it was unaffected.
- **Fix:** pass a writable home for that one run: `docker compose run --rm --no-deps -e HOME=/tmp -e XDG_CONFIG_HOME=/tmp app php artisan tinker --execute=...`. Checked on this machine: all five `*_CALLBACK_TOKEN` / `IDENTIFICATION_API_KEY` lines printed. `QUICKSTART.md` step 2 now has the flags and its troubleshooting list has an entry. The Dockerfile and compose file were not changed; a possible permanent fix is `ENV HOME=/tmp` (or a writable home) for `www-data` in `docker/app/Dockerfile`, not done.
- **Related, same session (setup friction, not code):**
  - `docker` was not recognised in PowerShell: Docker Desktop's per-user install puts `docker.exe` in `%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin` and that folder was not on PATH. Fixed by adding it to the user PATH (new terminals only).
  - The first `docker compose run ... app` looked hung for over 10 minutes: it was building the `app` image, with the frontend stage (`composer install`, `npm ci`, `npm run build`) taking 13 minutes. Normal for a first build; cached afterwards. Noted in the QUICKSTART troubleshooting list.

## 17. `COMPOSE_FILE` example used `:` as the separator, which fails on Windows — FIXED (docs/comments) (2026-10-30)

- **Symptom:** `$env:COMPOSE_FILE = 'docker-compose.yml:docker-compose.decoupled.yml'` then any `docker compose` command fails with `compose file "docker-compose.yml:docker-compose.decoupled.yml" set by COMPOSE_FILE environment variable is invalid: GetFileAttributesEx ...: The system cannot find the file specified.`
- **Cause:** Compose splits `COMPOSE_FILE` on the OS path-list separator: `:` on Linux/macOS, `;` on Windows. On Windows the `:` version is read as one file name.
- **Fix:** use `;` (or set `COMPOSE_PATH_SEPARATOR`). Changed in the header comments of `docker-compose.yml` and `docker-compose.decoupled.yml`, in `DEPLOYMENT_HANDBOOK.md` ("Running the stack"), and the new local-vs-decoupled section in `QUICKSTART.md` uses `;`. Checked on this machine: with `;` `docker compose config --services` lists the services; with `:` it fails as above. The `-f docker-compose.yml -f docker-compose.decoupled.yml` form was never affected.
