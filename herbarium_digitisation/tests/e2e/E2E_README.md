# E2E tests (Playwright)

Browser tests for the Herbarium platform. Config lives in the repo-root `playwright.config.ts`;
specs, helpers and this file live here. The full plan is `~/.claude/plans/i-want-you-to-abstract-dongarra.md`.

## Running

From the **repo root**:

| Command | What it does |
|---|---|
| `npm run e2e:build` | Rebuild frontend assets (`public/build`). Run when UI source changed and `npm run dev` is not running. |
| `npm run e2e` | Everything except `@real` specs. Needs only PHP + Postgres. |
| `npm run e2e:real` | Only `@real` specs (live microservices, see below). |
| `npm run e2e:ui` | Playwright UI mode, non-real specs. |
| `npx playwright test auth/ --project=chromium` | One folder / file / `-g "title"`. |

One-time setup: create an empty Postgres database named `herbarium_e2e` (same server and credentials as `.env`).
Everything else (migrate, seed, server) is started by Playwright.

### How the test app works
- `webServer` runs `migrate:fresh --seed`, then `E2eSeeder`, then `php artisan serve` on **port 8100** with env overrides
  (`DB_DATABASE=herbarium_e2e`, `CACHE_STORE=array`, `BROADCAST_CONNECTION=null`, `MAIL_MAILER=log`, `DIGITISATION_OUTPUTS_DISK=local`, known callback tokens).
  The DB is reset on **every run**; your dev server (8000) and `herbarium_db` are untouched.
- `auth.setup.ts` (the `setup` project) logs in once as the staff user and the admin, saving sessions to `playwright/.auth/{user,admin}.json` (gitignored).
  It also switches **all four pipeline stages off** (IQC, colour correction, OCR, HerbaScan) so upload pages don't wait on services. Pipeline specs turn them on themselves.
- Default session in specs is the **staff user**. Override per file/describe: `test.use({ storageState: ADMIN_STATE })` or `GUEST_STATE` (from `env.ts`).
- Chromium only. `E2E_ALL_BROWSERS=1` adds firefox and webkit. 1 worker, 1 local retry (`E2E_WORKERS` to change).
- `E2E_BASE_URL=http://...` targets an already-running app instead (no DB reset).

### Seeded accounts
| Email | Password | Role / status | Used for |
|---|---|---|---|
| `test@example.com` | `1234` | senior botanist, active | default session (sees every record) |
| `junior@example.com` | `1234` | junior botanist, active | RBAC specs: own records only (`JUNIOR_STATE`) |
| `admin123@gmail.com` | `Admin123!` | admin, active | admin session |
| `inactive@example.com` | `1234` | inactive | login refused |
| `pending-login@example.com` | `1234` | pending | login refused |
| `pending-approve@example.com` | `1234` | pending | admin approves it |
| `pending-decline@example.com` | `1234` | pending | admin declines it |
| `twofa@example.com` | `1234` | active | 2FA spec only (serial, ends with 2FA disabled) |
| `settings@example.com` | `1234` | active | `browse/profile-settings` only (name, language, password change; serial) |

Env overrides: `E2E_EMAIL`, `E2E_PASSWORD`, `E2E_ADMIN_EMAIL`, `E2E_ADMIN_PASSWORD`, `E2E_PORT`, `E2E_DB_DATABASE`, `*_CALLBACK_TOKEN`.

## Layout
```
tests/e2e/
  env.ts                 shared URLs, credentials, storage-state paths, callback tokens
  auth.setup.ts          one-time logins + pipeline baseline
  package.json           {"type":"commonjs"}: needed because the parent package is ESM
  fixtures.ts            `test` for browse specs: blocks off-site requests, collects page errors
  helpers/api.ts         requestAsSession()/postAsSession(): API calls as the logged-in user (XSRF header)
  helpers/totp.ts        RFC 6238 TOTP for the 2FA spec
  auth/                  login, route guards, account approval, 2FA
  admin/                 user management, pipeline settings, WFO import
  browse/                segmentation review (read + edit), page smoke, history, stats, species, labels, annotation, mobile scan, profile/settings
  pipeline/              microservice callbacks (Herbascan, IQC, OCR, colour correction, re-segment) with fake payloads
  batch-upload.spec.ts   digitisation (chunked upload on pick, Next Step) + identification UI, endpoints stubbed
database/seeders/E2eSeeder.php   extra accounts above (run only by the e2e server)
```

## Conventions
- **`@real`** in a test title = needs live services (Herbascan 9000, IQC 9001, OCR 8002 + GPU, Ollama, SeaweedFS). Excluded from `npm run e2e`.
- Known app bugs are encoded with `test.fail(...)` and a comment saying what to remove once fixed, so the suite stays green and flips red when the bug is fixed.
- Stale-but-unrewritten tests use `test.fixme` with the reason.
- Mutating tests must leave state that later tests (and reruns, since DB is reset anyway) tolerate. Serial files document their order.

## Status

| Phase | Scope | State |
|---|---|---|
| 0 | Infrastructure (own app + DB, shared login, scripts) | Done |
| 1 | Auth & accounts (`auth/`) | Done |
| 2 | Admin pages (`admin/`) | Done |
| 3 | Browse & annotate pages (`browse/`) | Done |
| 4 | Digitisation job flow (stubbed endpoints, segmentation review edits, microservice callbacks; `@real` pipeline run) | Done except the `@real` run |
| 5 | CI workflow | Dropped: the suite is run locally |

Last full run (retries off, 2026-10-20, after the PCD removal and guest audit): 108 passed, 3 failed, 4 skipped; the 3 failures were fixed and re-run green (see changelog). Full run after the additions: 125 passed, 1 skipped, 0 failed (6.6 min). Added `browse/segmentation-edit.spec.ts` (10 tests) was added and the 3 `fixme` digitisation tests were rewritten (no `fixme` left); only the label-PDF download is skipped, until the template is in the repo.

## Known app bugs found by the tests
None open. Fixed 2026-10-20 (their `test.fail` markers are gone, the tests now assert the correct behaviour):
- 2FA success redirected to a 404: `config/fortify.php` `home` was `/dashboard`. It is now `/`, and `TwoFactorLoginResponse` is bound to `LoginResponse`, so a 2FA login lands like a normal one (admins on their dashboard).
- A `completed` callback after a failure still imported measurements: `DigitisationJobCallbackController::status()` now runs its completion side effects only when the job's own status is `completed` (a replay on a completed job still goes through).

## Observations from reading the code (not covered by a test)
- `public/templates/herbarium_label_template.pdf` is committed, and `python fetch_models.py` restores it from the HF repo if it goes missing. Without it the labels page shows an alert and disables download; the download test and the "template not available" test each skip themselves depending on whether the file exists.

## Gotchas
- **Off-site requests are blocked in every spec** (`fixtures.ts`, auto fixture). Seeded images point at S3 on a LAN IP, and maps/fonts load from CDNs; waiting for them to time out made `page.goto` take 30 s+. Import `test`/`expect` from the `fixtures` module (`./fixtures` or `../fixtures`), not `@playwright/test`, in every new spec (`import type { Page }` can still come from Playwright), and call `expectNoPageErrors()` for the no-uncaught-errors check.
- **Fast iteration.** Reseeding takes about a minute per run. Start the app yourself once (same env as `webServer` in `playwright.config.ts`, then `migrate:fresh --seed`, `db:seed --class=E2eSeeder`, `serve --port 8100`) and run `E2E_BASE_URL=http://127.0.0.1:8100 npx playwright test <file>`. That skips the reset, so mutating specs (password change, language) leave state behind: finish with a normal `npm run e2e`, and stop that server first (port 8100).
- **Forms clear after a rejection** (password settings, OTP). Refill every field on the next attempt.
- **Radix toggles are `radio` roles**, not buttons (labels page: Manual Entry, Existing Specimen).
- **Substring button names:** `getByRole('button', { name: 'EN' })` also matches "Enable 2FA"; use `exact: true`.
- **Stale frontend build.** With no `public/hot`, Laravel serves `public/build`. If it predates the source, specs fail against old UI text. Run `npm run e2e:build` (about 80 s) or keep `npm run dev` running.
- **Single-threaded server: one slow request stalls the whole suite.** `php artisan serve` on Windows handles one request at a time, and PHP keeps running a request after the browser disconnects. So anything slow left over from a previous test blocks the next test's navigation, which then fails with `page.goto: net::ERR_ABORTED` after the 30 s test timeout. Two culprits found and fixed:
  - `/api/service-status` (polled by the sidebar on every page) opens a TCP connection to ~10 services with a 1.5 s timeout each, about 14 s when they are down. `fixtures.ts` stubs it.
  - A real `POST /digitisation` (the upload page uploads on pick) writes to object storage on an unreachable host and hangs. Always stub that POST in tests that pick or drop files (see `batch-upload.spec.ts` drag-and-drop).
  If a test fails with `ERR_ABORTED` in `beforeEach`, suspect the **previous** test, not the page it was navigating to. Tests run on 1 worker; local retries are 1, CI 2.
- **Login throttle** (`5/min`) is effectively off because `CACHE_STORE=array`; throttling itself is not covered.
- **OTP input** (`input-otp`) keeps its old value after a rejected code and `maxLength` blocks typing, so the 2FA spec clears it with Ctrl+A / Backspace before typing. Don't use `fill()` there.
- **Pipeline baseline.** `auth.setup.ts` turns all four stages off and the retrain threshold is 0. Specs that change either must restore it (see `admin/pipeline-settings.spec.ts` `afterEach`).
- **Negative tests need a transport check.** "X is refused and nothing changed" passes just as well on a CSRF 419 or a wrong URL, so those specs also assert the status is not 404/405/419. The staff guard test was mutation-checked (removing `is_admin` from the effective route makes it fail).
- **Digitisation page flow:** files upload on pick (chunks of 10 into one job, only the last chunk finalises), the page polls `/api/digitisation/jobs/{id}/status`, and **Next Step** enables once an image is accepted, then POSTs `/submit` and goes to `/digitisation1?job_id=`. A pick after an upload starts a fresh batch. Specs stub all three endpoints (`stubUpload()`); folder upload was removed from this page and from the identification page.

## Changelog
- **2026-10-15**: Phase 0 + 1. Own app/DB, shared sessions, `E2eSeeder`, auth specs (login, guards, approval, 2FA), `fixme` on three stale digitisation tests, README added.
- **2026-10-15 (later)**: Phase 2. `admin/` specs: users (list/search, create, validation, edit, staff blocked), pipeline settings (toggle, persistence, threshold, guards), WFO import (confirm, bad dirs, pending run), PCD retrain runs (actions per status, wrong-state guards, epoch validation, zip-only import). `E2eSeeder` now seeds two PCD runs. Existing PCD spec's start-button probe given a 2 s timeout.
- **2026-10-15 (later still)**: Phase 3. `browse/` specs (8 files, 46 tests): page smoke incl. map and plant-details, history filters, stats filter/pagination, species catalog/search/detail/specimens, labels (picker, field API, history log; PDF download when the template exists), OCR annotation CRUD over the API, mobile-scan signed links, profile/settings (name, language, appearance, password). New `fixtures.ts`, `requestAsSession()`, seeded `settings@example.com`; `expect` timeout 10 s.
- **2026-10-15 (stability)**: Found why the identification tests failed every first attempt: the drag-and-drop test fired a real upload that hung the single-threaded server. Stubbed it, made `fixtures.ts` off-site blocking automatic, stubbed `/api/service-status`, and moved every spec onto the shared fixture. Full run with retries off: 115 passed, 5 skipped, 0 flaky.
- **2026-10-19**: the PCD labelling tab, the retraining pipeline and the detection-review gate were removed (Phase 5). Deleted: `admin/pcd-retrain-runs.spec.ts`, `pcd-retrain.spec.ts`, the retrain-threshold test in `admin/pipeline-settings.spec.ts`, the `/admin/pcd-retrain` guard entry, and the seeded retrain runs. None of these were re-run.
- **2026-10-19**: guest audit (Phase 6). The digitisation block was already behind `auth`; the specimen/stats/species data routes and the three `/api` lookups (`species-labels`, `species-check`, `geoname-lookup`, moved from `routes/api.php`, which has no session) now are too. Only login, register, password reset, 2FA, the signed `/scan` link, `broadcasting/auth`, framework routes and the bearer-token callbacks stay open; `tests/Feature/GuestRoutesAuditTest.php` fails on any other route outside `auth`. The e2e guard list was extended, not re-run.
- **2026-10-20**: first full run since the PCD removal / guest audit: no app regressions, route guards pass. `browse/segmentation-review.spec.ts` updated for the redesigned page (scale and the collapsed "Not segmented" list are checked via the Scale & boxes tab / details summary; the outline switch is now the "Hidden" radio). `admin/users.spec.ts` create-user test got a 60 s timeout and a 30 s redirect wait (it flaked when `/admin/users` took 14 s on a busy machine).
- **2026-10-20 (Phase 4, part 1)**: `browse/segmentation-edit.spec.ts`: access (someone else's job is readable, every change 403; an admin can change a job they do not own; owner), scale (validation, manual value, reset to the ruler, cm values follow), delete/restore, cross-job component and unknown job (404), polygon validation, box corrections (validation, staged, blocks accept/reopen, discard), accept/reopen from the page. `E2eSeeder` now seeds two more review jobs (`e2e-review-edit` owned by staff, `e2e-review-admin` owned by the admin) and `px_per_cm_detected`. The access test was mutation-checked (forcing `isEditableBy` to true makes it fail). Not covered because Herbascan is not running: a valid outline redraw and sending boxes to re-segment (`@real`). `batch-upload.spec.ts`: the 3 `fixme` tests rewritten for upload-on-pick (chunking 10+10+3 into one job, non-images skipped, Next Step disabled until accepted then submit and redirect, a second pick starts a fresh batch); the removed folder-upload test dropped.
- **2026-10-20 (Phase 4, part 2)**: `pipeline/callbacks.spec.ts` (25 tests) plays the microservices by posting to the bearer-token callbacks and reads the result through the status / outputs / ocr-results endpoints. Covers: per-service token checks (none, wrong, another service's token: 401; unknown job: 200 so the service does not retry; malformed payload: 422), the Herbascan lifecycle (forward moves, a step backwards ignored, unrecognised status stored, completed with inline results, terminal job cannot move, `cancel_requested` = failed), replayed completions (unreviewed job: rows replaced not doubled; reviewed job: untouched), the re-segment callback (202, never changes job status or measurements), IQC (decisions, counts, wait-for-submit state, duplicate completion ignored) and OCR (running, failed, retry completes). `E2eSeeder::seedCallbackJobs()` seeds one job per scenario. The reviewed-job replay test was mutation-checked (disabling `skipBecauseReviewed` makes it fail). Found app bug #2 above. Not covered because the queue has no worker: artifact download, component ingest and applying a re-segment result (Pest covers those).
- **2026-10-20 (clean run)**: full suite, retries off, after the app fixes: 147 passed, 1 skipped, 1 failed. The failure was the identification folder-pick test, stale since the folder button was removed (`fd7bde8`); that test and its `makeFolder` helper were deleted. Both known app bugs are fixed, so the suite has no `test.fail` markers left.
- **2026-11-04 (RBAC)**: the app now follows the RBAC matrix (admin = users/system/own account only, senior = any record, junior = own records, pending = holding page). `E2eSeeder` makes `test@example.com` a senior botanist and seeds `junior@example.com`; `auth.setup.ts` saves a junior session. Updated: pending login and registration (now land on `/pending`), pipeline-settings (the upload page is checked as a botanist), segmentation-edit (junior refused, senior may edit another's job). New `auth/rbac.spec.ts`.
- **2026-11-08 (clean run after RBAC)**: assets rebuilt (`npm run e2e:build`), full suite, retries off, chromium: 165 passed, 1 skipped, 0 failed, 0 flaky (7.6 min). The skip is the label-PDF download (template not in the repo).
- **2026-11-08 (rotation)**: `pipeline/rotation.spec.ts` drives the review modal on a seeded upload (`e2e-rotation`, 60x30, red left / blue right): IQC is played by callback, the sheet is rotated and the job started, and two small receivers (ports in `env.ts`, the e2e app is pointed at them in `playwright.config.ts` instead of the `.env` hosts) check that OCR and HerbaScan both got the upright 30x60 sheet with red on top, that the review page serves that same copy, and that the rotation is then locked. Mutation-checked (flipping the rotation direction makes the pixel check fail). The e2e app no longer reads `HERBASCAN_SERVICE_URL`/`OCR_PIPELINE_URL` from `.env`.
