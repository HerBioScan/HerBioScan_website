# Laravel Application (`herbarium_digitisation`)

This monorepo, `herbarium_digitisation/` — the central app every other module doc in
this folder is a microservice *of*. Not a page-by-page audit (see
[`../pages/`](../pages/) for that); this is the platform layer: what the app is built
on, what it depends on, and the cross-cutting components (auth, realtime, queues,
storage) that every page and every microservice integration sits inside of.

## Overview

Laravel 12 (PHP 8.2+) + Inertia.js v2 + React 19: server-side routing/controllers,
client-rendered pages, no separate hand-written REST API for the UI itself (Inertia
responses carry page props directly). PostgreSQL is the database (despite Laravel's
own stock scaffolding defaulting to MySQL — see "Known gaps/gotchas"). SeaweedFS
(S3-compatible) is the file store, accessed through a **custom** Flysystem driver, not
the stock one. Laravel Reverb provides realtime push (job progress, notifications).
Queues are **database-backed**, not Redis — two logically separate worker setups (see
"Queues"). Every microservice documented elsewhere in this folder
([`IMAGE_QUALITY_CHECK.md`](IMAGE_QUALITY_CHECK.md), [`COLOUR_CORRECTION.md`](COLOUR_CORRECTION.md),
[`HERBASCAN.md`](HERBASCAN.md), [`SPECIES_IDENTIFICATION.md`](SPECIES_IDENTIFICATION.md),
[`DIGITISATION_PIPELINE.md`](DIGITISATION_PIPELINE.md)'s OCR service) is called out to
as an HTTP client from this app; none of them call back into anything but this app.

## Dependencies

### PHP (`composer.json`)

| Package | Role |
| --- | --- |
| `laravel/framework` ^12.0 | Core framework |
| `inertiajs/inertia-laravel` ^2.0 | Server adapter for Inertia — page responses carry React component name + props |
| `laravel/fortify` ^1.37 | Login/register/password-reset/email-verification/2FA backend (views wired separately, see "Auth") |
| `laravel/reverb` ^1.10 | Self-hosted WebSocket server (Pusher-protocol-compatible) |
| `pusher/pusher-php-server` ^7.2 | Reverb speaks the Pusher wire protocol — this is the PHP-side client for it, not an actual Pusher account |
| `league/flysystem-aws-s3-v3` ^3.35 | S3-compatible filesystem adapter — backs the custom `s3-public-signing` driver (see "Storage") |
| `intervention/image` | Image manipulation — thumbnail generation commands only (not used in the live upload path) |
| `laravel/wayfinder` ^0.1.9 | Generates typed TS route/controller-action helpers into `resources/js/actions/` at build time |
| `laravel/tinker` | REPL, dev-only in practice |
| `fakerphp/faker` | Test/seed data generation |
| **dev**: `pestphp/pest` + `pest-plugin-laravel` | Test framework |
| **dev**: `laravel/pint` | Code style (PSR-12-based) |
| **dev**: `laravel/sail`, `laravel/pail` | Docker dev helper / log tailing — this app's actual Docker setup is the hand-written root `docker-compose.yml`, not Sail |
| **dev**: `laravel/boost` | Anthropic/AI-assistant integration (Laravel's own MCP-style dev tooling) — not part of the runtime app |

**Notably absent**: `laravel/sanctum` — there are no API tokens. Every non-Inertia
HTTP endpoint in this app is either an internal microservice callback
(bearer-token-protected, one `VerifyXCallbackToken` middleware per service) or an
Inertia page's own same-origin `fetch` call under the session cookie. See "Auth."

### JavaScript (`package.json`)

| Group | Packages | Notes |
| --- | --- | --- |
| Core | `@inertiajs/react`, `react`/`react-dom` 19, `typescript`, `vite` | |
| UI | `@radix-ui/*`, `@headlessui/react`, `tailwindcss` v4, `tw-animate-css`, `class-variance-authority`, `tailwind-merge`, `lucide-react` | shadcn-style component set on Tailwind |
| **Also UI** | `styled-components` | A **second**, independent styling system — real dependency, not legacy cruft (e.g. `CoordinateMapModal.tsx`/`CoordinatePicker.tsx` use it) — see "Known gaps/gotchas" |
| Maps | `leaflet`, `react-leaflet`, `leaflet.heat`, `georaster`, `georaster-layer-for-leaflet`, `world-atlas`, `topojson-client` | Species-distribution/map pages |
| Charts | `recharts` | Stats page (see `project-stats-page` memory) |
| Realtime | `laravel-echo`, `pusher-js` | Speaks to Reverb over the Pusher protocol — see "Realtime" |
| Mobile-scan | `qrcode` | Renders the phone-pairing QR code — see "Other platform features" |
| Misc | `pdf-lib` | PDF generation (label/measurement exports) |
| Build | `laravel-vite-plugin`, `@laravel/vite-plugin-wayfinder`, `@vitejs/plugin-react`, `babel-plugin-react-compiler` | |
| Test/lint | `vitest`, `@testing-library/react`, `eslint` (+ plugins), `prettier` (+ Tailwind plugin) | |

## Platform components

### Realtime: Laravel Reverb

Runs as its own container (`php artisan reverb:start`, port 8080), sharing the same
image/codebase as the `app`/queue containers via one Docker Compose YAML anchor (see
"Dev/ops entry points"). Reverb speaks the **Pusher protocol** — the frontend connects
with `laravel-echo` + `pusher-js`, not a Reverb-specific client; `pusher-php-server` is
the PHP-side counterpart. Server-to-Reverb traffic is plain HTTP inside the Docker
network (`REVERB_SCHEME=http`, `REVERB_HOST=reverb`); the **browser's** connection
details (`VITE_REVERB_APP_KEY`, host/port) are baked into the frontend bundle at
**Docker build time** as a build `ARG`, not read at container runtime — rotating the
Reverb key needs a frontend rebuild, not just an env change + restart.

**Private channels** (`routes/channels.php`), all authorized by matching
`$user->user_id` against the channel's `{userId}` segment (the `User` model's primary
key is `user_id`, not `id` — note on the first channel's own authorization closure):

| Channel | Purpose |
| --- | --- |
| `App.Models.User.{id}` | Laravel's own default per-user channel |
| `digitisation.user.{userId}` | HerbaScan/digitisation job progress |
| `mobile-scan.user.{userId}` | Phone-scan connect/upload status |
| `notifications.user.{userId}` | The in-app notification bell |
| `identification.user.{userId}` | AI species-identification job status |
| `wfo-import.admin.{userId}` | WFO taxonomy import progress — admin-only, re-checks `$user->role === 'admin'` on every subscribe, not just at channel creation |

**Broadcast events** (`app/Events/`): `DigitisationJobStatusUpdated`,
`IdentificationStatusUpdated`, `MobileScanStatusUpdated`, `NotificationUpdated`,
`WfoImportStatusUpdated` — one per channel above (`NotificationUpdated` backs the
shared notification-bell channel for all job types).

**Failure handling**: a broadcast failure (Reverb down, timeout) is caught and logged,
never allowed to fail the underlying job — `ProcessIdentificationJob.php`'s own
comment is explicit that the DB writes have already succeeded by that point, so the
job is genuinely fine even if the realtime push never reaches the browser; the
frontend has a polling fallback for exactly this case.

### Queues — database-backed, two isolated worker setups

No Redis, no Horizon — plain `php artisan queue:work`, restarted by Docker's
`restart: unless-stopped` if it crashes, not supervised by anything more sophisticated.

| Connection | Table | Queues | Worker container | Used by |
| --- | --- | --- | --- | --- |
| `database` (default) | `jobs` | `iqc`, `cc`, `default` | `queue-default` (`--queue=iqc,cc,default`) | `DispatchImageQualityCheckJob`, `DispatchColourCorrectionJob`, everything else |
| `identification_database` | `identification_jobs` (own table) | `identification` | `queue-identification` (dedicated) | `ProcessIdentificationJob` |

The identification queue is **structurally isolated** — its own DB table, own
connection, own worker container — specifically so a single identification job
(up to ~240s: two blocking synchronous HTTP calls to `/predict` then `/heatmap`, see
[`SPECIES_IDENTIFICATION.md`](SPECIES_IDENTIFICATION.md)) can never starve the much
faster `iqc`/`cc`/`default` queue a single shared worker serves. Failed jobs land in
`failed_jobs` (`database-uuids` driver, Laravel's default) for the main connection, and
a separate `identification_failed_jobs` table for the identification one.

### Storage: SeaweedFS via a custom S3 driver

The default disk (`FILESYSTEM_DISK=s3`) uses driver `s3-public-signing` — **not**
Flysystem's stock `s3` driver. Registered in
`AppServiceProvider::registerPublicSigningS3Driver()`, backed by
`app/Filesystem/PublicSigningS3Adapter.php`. The reason: server-side traffic (this
app's containers → SeaweedFS) uses the internal Docker hostname
(`AWS_ENDPOINT=http://seaweedfs:8333`), but **presigned URLs handed to the browser**
must be signed for a different, externally-reachable address
(`AWS_PUBLIC_ENDPOINT`, e.g. `http://localhost:8333` or a LAN IP for other devices) —
a single `S3Client` can't serve both roles correctly, so the adapter wraps **two**
`S3Client` instances (one for real traffic, one purely for presigning) behind one
Flysystem-facing driver. `local`/`public` disks still exist (stock Laravel scaffolding)
but aren't the app's default; most file writes in this codebase go through `s3`.

### Auth: Fortify, session-based, no API tokens

`laravel/fortify` provides the login/register/password-reset/email-verification/2FA
*backend logic*; `FortifyServiceProvider` wires its views to **Inertia pages**
(`Inertia::render('auth/login', ...)`, etc.) instead of Fortify's own Blade defaults,
and swaps in a custom `LoginResponse` so a 2FA-completed login lands wherever a normal
login would. Single guard, `web`, session-driven (`config/auth.php`) — no Sanctum, no
API tokens; see "Dependencies" above. A `passkeys` table and two-factor columns on
`users` exist, so WebAuthn/passkey login and 2FA are both supported login methods
alongside password auth.

Role/access control is custom middleware, not a package: `EnsureUserIsAdmin`,
`EnsureUserIsActive` gate routes by `role`/account status; one Laravel `Gate` policy
(`DigitisationJobPolicy`, on `ExtractJob`) covers object-level authorization.

### Other platform features (outlook only — not deep-dived here)

- **Mobile/phone-scan upload** — `MobileScanController::link()` mints a signed,
  time-limited URL (`URL::temporarySignedRoute`, 60 min) carrying the desktop user's
  id in the signature, so the phone needs **no login of its own**. The desktop renders
  it as a QR code (`qrcode` npm package); photos taken on the phone feed into the same
  `DigitisationIngestionService` the normal upload page uses, with live status pushed
  back over `mobile-scan.user.{userId}`.
- **WFO (World Flora Online) taxonomy import** — `WfoImportController` +
  `wfo_import_runs`/`wfo_names`/`wfo_taxa`/`wfo_synonyms` tables +
  `ImportWfoData`/`FilterWfoGenus` console commands: an admin-only bulk import feeding
  the species-name resolution (`PlantSpeciesResolutionService`) both digitisation and
  identification rely on for matching OCR'd/predicted names to accepted taxonomy.
- **Geonames-based place lookup** — `geonames`/`geoname_alternate_names` tables +
  `ImportGeonamesData` command, backing `GeonamePlaceLookupService` (see
  [`DIGITISATION_PIPELINE.md`](DIGITISATION_PIPELINE.md)'s "Data ingested").
- **Thumbnail generation** — `intervention/image`-backed console commands
  (`GenerateThumbnails`, `GenerateSampleThumbnails`), run once during
  seed/migration (see "Dev/ops entry points"), not on every upload.
- **A plant-component-detector (PCD) labelling/retraining subsystem existed and was
  removed.** `pcd_annotation_tables`, `pcd_retrain_runs`, `pcd_images`,
  `annotation_batches` were all built, then dropped by the
  `drop_pcd_labelling_and_retraining` migration — worth knowing if older code, docs,
  or memory notes still reference them; treat those as historical, not current.

## Data model outlook (grouped, not exhaustive — see `database/migrations/` for the full list)

| Area | Core tables |
| --- | --- |
| Digitisation ingestion | `extract_jobs`, `extract_job_images` (dozens of `add_*` columns for IQC/CC/OCR/HerbaScan/resegment/human-corrections), `extract_job_artifacts`, `extract_job_components`, `herbarium_sheet_edits`, `pipeline_settings` |
| Herbarium records | `herbarium_sheets` (annotation, collection-date-precision, vernacular-name, uncorrected-path columns added over time) |
| OCR/annotation | `ocr_annotations`, `annotation_batches`, `label_generations` |
| Species identification | `identification_requests`, `identification_predictions`, `identification_jobs` (queue table), `identification_failed_jobs` |
| Taxonomy/species | `plant_species`, `species_attributes`, `plant_species_attribute`, `associated_species`, `wfo_names`, `wfo_taxa`, `wfo_synonyms`, `wfo_import_runs` |
| SDM | `species_distribution_models`, `species_future_projections` |
| Geo | `geonames`, `geoname_alternate_names` |
| Misc domain | `institutions`, `field_photos`, `inferences`, `plant_measurements` |
| Auth/platform | `users` (+ `role`/`status`/two-factor/`locale` columns), `passkeys`, `notifications`, `jobs`/`job_batches`/`failed_jobs`, `cache`, `sessions` |
| **Removed** | `pcd_*`/`annotation_batches`-adjacent retraining tables — see above |

## Dev/ops entry points

- **Local dev** (`composer.json` scripts) — `composer run dev` runs the PHP dev
  server + `php artisan queue:listen` + `npm run dev` (Vite) concurrently, no Docker;
  `dev:ssr` adds Inertia SSR plus `laravel/pail` log tailing.
- **Docker** — every PHP-side container (`app`, `queue-default`, `queue-identification`,
  `reverb`, `scheduler`, `migrate`) builds from the **same image/Dockerfile** via one
  YAML anchor (`x-laravel-app` in the root `docker-compose.yml`) — they differ only in
  their `command`. All are pinned to the same Postgres (`pgsql`) and SeaweedFS
  connection details, hardcoded into that shared anchor rather than left to each
  container's own `.env` (see "Known gaps/gotchas" for why).
- **`migrate`** is a one-shot container (`restart: 'no'`): runs `migrate --force`,
  and if `SEED_DATA=true` also runs `storage:migrate-to-s3`, `db:seed`, and both
  thumbnail-generation commands — this is the only place those run automatically.
- **`scheduler`** runs `php artisan schedule:work` continuously — see "Known
  gaps/gotchas," there is currently nothing registered for it to run.

## Known gaps / gotchas

- **The `scheduler` container is a no-op today.** It runs `php artisan schedule:work`
  in a loop, but neither `routes/console.php` nor any `ServiceProvider` registers a
  single `Schedule::` entry — it's running infrastructure with nothing scheduled.
  Any periodic housekeeping that exists (e.g. `colour_correction`'s own output-dir TTL
  pruning) runs inside that microservice itself, not via this scheduler.
- **Two independent styling systems coexist in the frontend**, both real dependencies:
  Tailwind v4 + the Radix/shadcn component set, **and** `styled-components`
  (e.g. `CoordinateMapModal.tsx`, `CoordinatePicker.tsx`). Don't assume either one is
  legacy cruft left over from a migration without checking which a given component
  actually imports.
- **`DB_CONNECTION` regressed to Laravel's stock `mysql` scaffold default during a
  2026-10-28/29 merge** (per the root `docker-compose.yml`'s own comment) — which
  would have silently pointed the `mysql` driver at the `pgsql` container had the fix
  not hardcoded `DB_CONNECTION`/`DB_HOST`/`DB_PORT`/`DB_DATABASE`/`DB_USERNAME` directly
  into the shared `x-laravel-app` anchor, independent of whatever
  `herbarium_digitisation/.env` (meant for a *native* Postgres install) says.
- **`VITE_REVERB_APP_KEY` is a Docker build ARG, not a runtime env var** — changing it
  requires rebuilding the frontend image, not just restarting containers with a new
  `.env`.
- **`migrate:fresh` silently empties the homepage gallery, every time, not just
  on first setup.** It drops `sheet_thumbnail_path`/`photo_thumbnail_path` with
  the rest of the DB, but the actual originals/thumbnails live in SeaweedFS
  (a separate store `migrate:fresh` never touches), so they aren't lost —
  just unlinked. Docker's `migrate` container re-links them automatically
  whenever `SEED_DATA=true` (it runs both thumbnail commands after `db:seed`,
  see "Dev/ops entry points" above); `dev-quickstart.ps1` (native) does the
  same on every re-run. Either path is skipped if you run `migrate:fresh
  --seed` by hand instead of through those scripts — `php artisan
  herbarium:generate-thumbnails` has to be run again manually in that case.
  Native generate-thumbnails is also more exposed to `Allowed memory size ...
  exhausted` (`BinaryImageDecoder.php`) than Docker: the `migrate` container
  always passes `-d memory_limit=-1`, while `dev-quickstart.ps1` relies on
  `php.ini`'s `memory_limit` already being raised to 1024M (README_MASTER.md
  §2) and doesn't pass the flag itself.
- **No Sanctum, no API tokens, anywhere in this app.** Every non-Inertia HTTP endpoint
  is either a bearer-token-protected internal microservice callback or a same-session
  Inertia page fetch — don't assume a general-purpose REST API exists for a future
  mobile app or third-party integration without building one.
