# Species Identification (AI/ML)

This monorepo, `ai_service_identification/` (Python, FastAPI, port 8001; Docker
service name `ai-identification`). Follows [`MODULE_FORMAT.md`](MODULE_FORMAT.md);
see [`README.md`](README.md) for how this folder is organised. Companion to
[`../DATAFLOW.md`](../DATAFLOW.md) §2 and
[`DIGITISATION_PIPELINE.md`](DIGITISATION_PIPELINE.md)'s "Species identification
(separate flow)" note — this module is **decoupled from specimen digitisation
entirely**: it never writes a `herbarium_sheets` row and is triggered from a
different page (`identification.tsx`, not the upload/review flow).

## Overview

A two-stage image classifier. Input: one photo (via `/identification`). Output: a
valid/invalid pre-filter verdict, then (if valid) a top-5 ranked list of candidate
species with confidence scores and metadata, plus an independent Grad-CAM++ attention
heatmap for the top prediction. Unlike every other microservice in this project
(IQC/CC/HerbaScan/`digitisation_pipeline`), this one is **fully synchronous** —
`/predict` and `/heatmap` are plain request/response HTTP calls, no job queue, no
callback contract.

Two models, both loaded eagerly at process startup, never per-request: **Stage A**
(`stageA_valid_final_best.pth`, an EfficientNet-B0 binary classifier) gates **Stage
2** (`bioclip2_latest.pth` on an `open_clip` ViT-L-14 backbone — "BioClip2" — matched
against a precomputed bank of per-species text embeddings). ~3.45GB of weights (not
in git, handed over separately — see "Known gaps/gotchas"). Gated behind the `id`
Docker Compose profile (GPU-reserving, not started by a plain `docker compose up`,
same reasoning as HerbaScan).

## How it's built

- **Entry point** — single FastAPI app (`app/main.py`), 3 routes: `/health`,
  `/predict`, `/heatmap`.
- **Eager, not lazy, model loading** — `load_everything()` (`model_loader.py:87-112`)
  runs once at import time, before the app starts serving: loads the species CSV,
  builds the `open_clip` ViT-L-14 model + its own preprocessing transform, loads the
  BioClip2 state dict onto it (`load_bioclip_state_dict()` strips common checkpoint
  wrapper prefixes — `module.`/`model.`/`backbone.` — and retries with `strict=False`
  if the strict load fails), loads the precomputed text-feature tensor, builds the
  species metadata map, and loads Stage A. **Stage A is soft-optional**: if
  `stageA_valid_final_best.pth` isn't present, `load_stage_a_model()` logs a message
  and returns `None` (`model_loader.py:50-54`) — every subsequent request then skips
  Stage A entirely rather than failing, with the response marking
  `stage_a: {"skipped": true, ...}`.
- **Zero-shot classification via embedding similarity, not a trained closed-set
  head.** `topk_species_predictions()` (`inference.py:62-112`) encodes the uploaded
  image, L2-normalizes it, and computes cosine similarity (scaled by the model's own
  learned `logit_scale`) against a bank of text embeddings for prompts like `"a photo
  of a {species name}"` (built once, offline, by
  `build_class_text_embeddings()`/`generate_gbif_assets.py` — not at request time).
  Softmax over that similarity bank is what's reported as `confidence` — see
  "Limitations/caveats" for what this does and doesn't mean.
- **Concurrency is throttled, not queued** — `asyncio.Semaphore(AI_MAX_CONCURRENT,
  default 2)` (`main.py:24`) limits in-flight inference; a request past the limit
  just waits for a slot inside the same HTTP call, there's no background job. The
  actual forward pass runs via `run_in_threadpool` since CLIP/EfficientNet inference
  is blocking.
- **Auth is actually wired up correctly here** — unlike IQC/CC's dead `*_API_KEY`
  config (see those docs), `service_auth.py` implements a real fail-closed-when-asked
  pattern: `require_service_token()` is a no-op if `IDENTIFICATION_API_KEY` is unset
  (default-open, with a startup warning via `check_startup()`), otherwise does a
  constant-time comparison of the `X-Service-Token` header
  (`hmac.compare_digest`, `service_auth.py:45-52`) and 401s on mismatch;
  `SERVICE_AUTH_REQUIRED=true` makes `check_startup()` **refuse to start the process
  at all** if the key is empty, so a deployment can force the check to exist rather
  than silently running open.
- **Dead code is left in place** — `inference.py:115-212` is an entire earlier
  Grad-CAM implementation, commented out, superseded by the live
  `generate_attention_heatmap()`. The two versions target *different* transformer
  blocks (old: `resblocks[8].ln_1`; live: `resblocks[9].ln_2`) — a reader diffing
  against the commented block is comparing against abandoned code, not an alternate
  code path still in use.
- **Asset generation is a one-off script, not part of the runtime** —
  `scripts/generate_gbif_assets.py` builds `species_label_gbif.csv`/
  `class_statistics_gbif.csv`/`class_text_features_gbif.pt` from a GBIF source CSV
  that lives in the *Laravel* repo (`../herbarium_digitisation/database/data/gbif_dataset.csv`).
  The script's own comment is explicit: class order **must** stay identical between
  the species CSV and the text-feature tensor, since predictions are matched purely
  by array index at inference time, not by name (`generate_gbif_assets.py:10-12`) —
  there is no runtime check of this invariant (see "Limitations/caveats").

## Pipeline flow (per request, `POST /predict`)

A 2-step gate, not a multi-stage job pipeline like HerbaScan's:

1. **Stage A — valid/invalid gate** (optional model, `main.py:70-78`). If loaded:
   preprocess with a **fixed** torchvision transform (resize 256 → center-crop 224 →
   ImageNet mean/std normalize, `inference.py:17-22`) — **not** the same
   preprocessing Stage 2 uses (see "Known gaps/gotchas") — run EfficientNet-B0,
   softmax over 2 classes (`invalid`=0, `valid`=1). `is_valid = p_valid >=
   STAGE_A_THRESHOLD` (default `0.7`). If invalid: **short-circuit** — Stage 2 never
   runs, the response has no `predictions` key at all, only `stage_a` and a
   `message`. Laravel's `ProcessIdentificationJob` specifically checks for the
   *absence* of `predictions` to detect this case and marks the whole request
   `failed` with Stage A's message (`ProcessIdentificationJob.php:97-104`). If the
   model never loaded at startup, Stage A is skipped entirely (not treated as
   invalid) and every image proceeds straight to Stage 2.
2. **Stage 2 — species identification** (always runs if Stage 1 passed or was
   skipped). Encode the image with BioClip2's vision tower, normalize, compute
   cosine similarity against every one of the *N* precomputed species text
   embeddings, scale by `logit_scale`, softmax, take top-5
   (`topk_species_predictions(..., k=5)`). Each result is enriched from `meta_map`
   (`utils.py:4-15`) with the species name, `category`, and a `Frequency_Bin` —
   a 3-tier label derived purely from GBIF occurrence counts (`total_images`):
   `"1. Most-seen (>1000)"`, `"2. Moderately-seen (<=1000)"`, `"3. Less-seen (<=100)"`
   — plus `class_index`, used by the frontend to look up sample images.

`POST /heatmap` **independently repeats Stage 2's forward pass** (it does not reuse
`/predict`'s result — Laravel makes two fully separate HTTP calls, see "Data
ingested") and additionally runs **Grad-CAM++** over vision-transformer block
`resblocks[9].ln_2`, targeted at the top-1 predicted class via a custom
`ClipOutputTarget` (`inference.py:216-223`), producing a base64-encoded PNG overlay.

## Data ingested

- **`POST /predict`** / **`POST /heatmap`** — multipart `file` upload, no other
  fields. Auth via `X-Service-Token` header (see "How it's built"). Each is a fully
  independent synchronous round-trip: `ProcessIdentificationJob.php` re-uploads the
  *same* image bytes to both endpoints (`$imageContents` read once from SeaweedFS,
  attached to both `Http::attach()` calls, `ProcessIdentificationJob.php:82-123`) —
  there's no shared-embedding optimization between the two calls; the image is
  decoded and encoded by the model twice.
- **Laravel entry point** — `POST /api/identify`
  (`PredictController::identify`, `PredictController.php:23-52`): validates the
  upload (`mimes:jpg,jpeg,png,tiff,tif`, max 50MB), stores it to SeaweedFS under
  `identification_pipeline/uploads/`, creates an `IdentificationRequest` row, and
  dispatches `ProcessIdentificationJob` onto a **dedicated** `identification_database`
  connection + `identification` queue — not the default/`iqc`/`cc` queues the
  digitisation flow shares.
- **Produced (read by Laravel)** — only the **top** prediction is written onto the
  main `IdentificationRequest` row (`predicted_species`, `confidence * 100`,
  `heatmap_path` — the base64 PNG decoded and re-uploaded to SeaweedFS under
  `identification_pipeline/heatmaps/{id}.png`); **all** returned top-5 results are
  additionally stored as separate `IdentificationPrediction` rows (`species`,
  `confidence * 100`, `rank`, `class_index`) for the UI to show alternatives.
- **Human correction loop** — `POST /api/confirm-identification`
  (`PredictController::confirmIdentification`) lets a user override the predicted
  species name; it's resolved against the World Flora Online registry via
  `PlantSpeciesResolutionService::resolveForConfirmation()` (name validity, synonym
  resolution — same resolver [`DIGITISATION_PIPELINE.md`](DIGITISATION_PIPELINE.md)
  uses for OCR'd species names) and recorded on the `IdentificationRequest` row
  itself (`corrected_species`, `correction_note`, `status: 'corrected'`). This never
  touches `herbarium_sheets` — it's a standalone identification log, not a
  digitisation record.

## Routes offered

### AI identification API (FastAPI, port 8001)

| Method | Route | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | none | Liveness check — does **not** require `X-Service-Token` even when auth is enabled |
| POST | `/predict` | `X-Service-Token` (if `IDENTIFICATION_API_KEY` set) | Stage A gate + Stage 2 top-5 species prediction |
| POST | `/heatmap` | `X-Service-Token` (if `IDENTIFICATION_API_KEY` set) | Independent Grad-CAM++ overlay for the top predicted class |

**No outbound callback contract at all** — the structural difference from every
other microservice documented in this folder. Both routes return their full result
synchronously in the HTTP response body; Laravel's queue worker blocks on each call
(up to 120s per call, `ProcessIdentificationJob.php:85,118`) rather than returning
immediately and waiting for a callback.

## Config / env

`ai_service_identification/.env` (per `.env.example` — both vars optional):

| Var | Default | Notes |
| --- | --- | --- |
| `IDENTIFICATION_API_KEY` | `""` (auth disabled, startup warning) | must equal Laravel's `IDENTIFICATION_API_KEY` (`config('services.identification_pipeline.api_key')`), sent as `X-Service-Token` via `ServiceToken::headers()` |
| `SERVICE_AUTH_REQUIRED` | `false` | if `true` and the key above is empty, the process **refuses to start** (`RuntimeError` from `check_startup()`) |
| `STAGE_A_THRESHOLD` | `0.7` | valid/invalid confidence cutoff; documented in this module's own `README.md`, overridable via `docker-compose.yml`'s `STAGE_A_THRESHOLD` build arg |
| `AI_MAX_FILE_BYTES` | 50 MiB | read directly in `main.py:22` — **not listed in `.env.example` or the README's own env-var table** (see "Known gaps/gotchas") |
| `AI_MAX_CONCURRENT` | `2` | read directly in `main.py:24` — same undocumented-in-`.env.example` gap |

**Resources**: GPU-capable but not required — `RUNTIME` build arg selects
`docker/requirements-{cpu,gpu}.txt` (CUDA 13.0 wheels for GPU), `model_loader.py`
auto-detects `torch.cuda.is_available()` and falls back to CPU with a printed
message. Gated behind the `id` Compose profile; `models/` (~3.45GB) is bind-mounted
read-only, never baked into the image.

## Key files

| File | Responsibility |
| --- | --- |
| `ai_service_identification/app/main.py` | FastAPI routes, upload size cap, concurrency semaphore, Stage A short-circuit logic |
| `ai_service_identification/app/model_loader.py` | Loads both models once at startup; soft-optional Stage A |
| `ai_service_identification/app/inference.py` | `run_stage_a`, `topk_species_predictions`, `generate_attention_heatmap` (+ dead earlier Grad-CAM implementation) |
| `ai_service_identification/app/service_auth.py` | `X-Service-Token` check — the one microservice in this project where this is actually wired up end-to-end |
| `ai_service_identification/app/utils.py` | `get_metadata_map` — merges species/class-stats CSVs, derives `Frequency_Bin` |
| `ai_service_identification/scripts/generate_gbif_assets.py` | One-off: builds the species CSVs + text-feature tensor from the Laravel repo's GBIF source data |
| `ai_service_identification/models/*.pth`, `*.bin`, `*.pt` | BioClip2 weights, Stage A weights, `open_clip` base weights, precomputed text-feature tensor — ~3.45GB, not in git |
| `herbarium_digitisation/app/Http/Controllers/PredictController.php` | `/api/identify`, `/api/identify/{id}/retry`, `/api/confirm-identification`, `/api/identification-status/{id}` |
| `herbarium_digitisation/app/Jobs/ProcessIdentificationJob.php` | Synchronous `/predict` + `/heatmap` calls, result persistence, user notification push |
| `herbarium_digitisation/app/Support/ServiceToken.php` | Builds the `X-Service-Token` header from `config('services.<name>.api_key')` |

## Limitations / caveats

What the technique itself cannot guarantee, independent of whether the code is
working exactly as intended:

- **"Confidence" is a similarity ranking, not a calibrated accuracy.** The reported
  score is softmax over cosine-similarity logits between the image embedding and
  each species' *zero-shot text-prompt* embedding ("a photo of a {species}") — not a
  validated per-class accuracy or a calibrated probability. Two species can produce
  very different confidence spreads purely based on how distinctive their names/visual
  prototypes are in CLIP's embedding space, independent of how visually similar the
  actual specimen photo is to either.
- **Prediction reliability scales with training representation, which the service
  surfaces but doesn't correct for.** `Frequency_Bin` literally labels a predicted
  species `"Most-seen"`/`"Moderately-seen"`/`"Less-seen"` from its GBIF image count —
  i.e. the module's own data acknowledges that under-represented species are less
  reliably identified — but the confidence *score* itself isn't adjusted for this.
  A `"Less-seen"` species can still report a high raw confidence number with no
  uncertainty penalty applied.
- **A fragile, unchecked ordering dependency underlies every prediction.**
  `species_label_gbif.csv` and `class_text_features_gbif.pt` must have identical
  row/index order — `generate_gbif_assets.py`'s own comment states this explicitly,
  since predictions are matched purely by array index, not by name. There is no
  runtime check that the two files actually agree; a mismatch from a bad
  regeneration would silently mislabel every prediction rather than erroring.
- **Stage A's gate is an unvalidated-in-this-repo binary classifier.** The
  valid/invalid threshold (`STAGE_A_THRESHOLD=0.7`) is configurable, but no
  validation report, confusion matrix, or accuracy figure for what that threshold
  trades off (false-rejecting real specimens vs. false-accepting non-specimen
  photos) ships anywhere in this repo.
- **The heatmap and the stored prediction are generated independently.** Because
  `/heatmap` re-runs its own Stage 2 forward pass rather than reusing `/predict`'s
  result, the two calls are only guaranteed consistent if nothing about the loaded
  model/weights/text-features changes between them within a single request's
  lifetime — a structural (if unlikely in practice) seam, not a shared computation.
- **Out-of-scope inputs are only handled by Stage A's binary framing.** There's no
  mechanism for "this is a plant, but not one in the fixed GBIF species list" or
  "this sheet shows more than one species" — every image that passes Stage A is
  forced into a top-5 ranking over the fixed label set, however poor the actual
  match, with no "none of these" option.

## Known gaps / gotchas

- **Stage A and Stage 2 preprocess the same image two different ways.** Stage A uses
  a hardcoded torchvision transform (resize 256/center-crop 224/ImageNet mean-std,
  `inference.py:17-22`); Stage 2 uses whatever `preprocess` `open_clip.create_model_and_transforms`
  returns for ViT-L-14. Each is tuned for its own checkpoint, but they're two
  independent pipelines applied to the same upload, not a shared preprocessing step.
- **`docker-compose.yml`'s own comment contradicts its own config.** The inline
  comment on the `ai-identification` service's `env_file` reads "Optional so a stack
  without it still starts, with auth disabled" — but the line directly below sets
  `required: true`. The service will **not** start without
  `./ai_service_identification/.env` present, contradicting the comment next to it.
- **`AI_MAX_FILE_BYTES`/`AI_MAX_CONCURRENT` exist but aren't documented anywhere a
  deployer would look.** Both are read directly in `main.py`, but neither appears in
  `.env.example` or the module's own `README.md` env-var table — a deployer
  following only those two references would never learn they exist.
- **Dead code**: an entire earlier Grad-CAM implementation sits commented out in
  `inference.py:115-212`, targeting a different transformer block than the live one
  — easy to mistake for an alternate path still in use.
- **No async/callback contract at all, unlike every other microservice here.**
  `ProcessIdentificationJob` blocks synchronously on each HTTP call (up to 120s ×
  2 = 240s worst case), tying up a queue worker for the full duration rather than
  dispatching and returning immediately the way the callback-based services do.
- **Model weights (~3.45GB) have no provenance/version record**, handed over
  "from a teammate" per this module's own `README.md` — the same gap flagged for
  `colour_correction`'s `herbarium_region.pt` in [`COLOUR_CORRECTION.md`](COLOUR_CORRECTION.md).
