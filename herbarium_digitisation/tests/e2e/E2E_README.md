# E2E tests (Playwright)

Browser tests for the Herbarium platform. Config lives in the repo-root `playwright.config.ts`;
specs, helpers and this file live here. The full plan is `~/.claude/plans/i-want-you-to-abstract-dongarra.md`.

## Running

From the **repo root**:

| Command | What it does |
|---|---|
| `npm run e2e:build` | Rebuild frontend assets (`public/build`). Run when UI source changed and `npm run dev` is not running. |
| `npm run e2e` | Everything except `@real` specs. Needs only PHP + Postgres. This is what CI runs. |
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
| `test@example.com` | `1234` | staff, active | default session |
| `admin123@gmail.com` | `Admin123!` | admin, active | admin session |
| `inactive@example.com` | `1234` | inactive | login refused |
| `pending-login@example.com` | `1234` | pending | login refused |
| `pending-approve@example.com` | `1234` | pending | admin approves it |
| `pending-decline@example.com` | `1234` | pending | admin declines it |
| `twofa@example.com` | `1234` | active | 2FA spec only (serial, ends with 2FA disabled) |

Also seeded: two finished PCD retrain runs (`e2e-run-failed`, `e2e-run-completed`). A *completed* run counts as "active" in the app, so the Start button on `/admin/pcd-retrain` is disabled in e2e. Never seed pending/running runs.

Env overrides: `E2E_EMAIL`, `E2E_PASSWORD`, `E2E_ADMIN_EMAIL`, `E2E_ADMIN_PASSWORD`, `E2E_PORT`, `E2E_DB_DATABASE`, `*_CALLBACK_TOKEN`.

## Layout
```
tests/e2e/
  env.ts                 shared URLs, credentials, storage-state paths, callback tokens
  auth.setup.ts          one-time logins + pipeline baseline
  package.json           {"type":"commonjs"}: needed because the parent package is ESM
  helpers/api.ts         postAsSession(): POST with the XSRF header
  helpers/totp.ts        RFC 6238 TOTP for the 2FA spec
  auth/                  login, route guards, account approval, 2FA
  admin/                 user management, pipeline settings, WFO import, PCD retrain runs
  batch-upload.spec.ts   digitisation + identification UI (pre-existing)
  pcd-retrain.spec.ts    admin PCD retrain page, read-only (pre-existing)
database/seeders/E2eSeeder.php   extra accounts above (run only by the e2e server)
```

## Conventions
- **`@real`** in a test title = needs live services (Herbascan 9000, IQC 9001, OCR 8002 + GPU, Ollama, SeaweedFS). Excluded from `npm run e2e` and CI.
- Known app bugs are encoded with `test.fail(...)` and a comment saying what to remove once fixed, so the suite stays green and flips red when the bug is fixed.
- Stale-but-unrewritten tests use `test.fixme` with the reason.
- Mutating tests must leave state that later tests (and reruns, since DB is reset anyway) tolerate. Serial files document their order.

## Status

| Phase | Scope | State |
|---|---|---|
| 0 | Infrastructure (own app + DB, shared login, scripts) | Done |
| 1 | Auth & accounts (`auth/`) | Done |
| 2 | Admin pages (`admin/`) | Done |
| 3 | Browse & annotate pages | Not started |
| 4 | Digitisation job flow (fake callbacks; `@real` pipeline run) | Not started |
| 5 | CI workflow (`.github/workflows/playwright.yml`) | Not started |

Last full run: 69 passed, 3 skipped, 2 flaky that pass on retry (5.3 min). The PCD spec was fixed after that run and passes with retries off.

## Known app bugs found by the tests
1. **2FA success redirects to a 404.** `config/fortify.php` `home` is `/dashboard`, which has no route. Covered by `auth/two-factor.spec.ts` ("lands on a working page", `test.fail`).
2. **Digitisation routes are unauthenticated.** `/digitisation` and `/api/digitisation/*` are outside both `auth` groups in `routes/web.php`; guests get 200. Covered by `auth/route-guards.spec.ts` (`test.fail` on `/digitisation`).

## Observations from reading the admin code (not covered by a test)
- `pcd_retrain.tsx` never renders `errors.run`, so a refused retry/cancel/promote/discard or a failed start gives the admin **no visible message**.
- `promote()` and `discard()` in `AdminPcdRetrainController` only catch `RuntimeException`; `cancel()` also catches `ConnectionException`. If Herbascan is down they probably 500 instead of showing an error. Unverified.
- The pipeline-settings routes are registered twice in `routes/web.php`; Laravel uses the later one, so edits to the first copy do nothing.

## Gotchas
- **Stale frontend build.** With no `public/hot`, Laravel serves `public/build`. If it predates the source, specs fail against old UI text. Run `npm run e2e:build` (about 80 s) or keep `npm run dev` running.
- **Single-threaded server.** `php artisan serve` on Windows handles one request at a time, so tests run on 1 worker and an occasional load timeout is retried once.
- **Login throttle** (`5/min`) is effectively off because `CACHE_STORE=array`; throttling itself is not covered.
- **OTP input** (`input-otp`) keeps its old value after a rejected code and `maxLength` blocks typing, so the 2FA spec clears it with Ctrl+A / Backspace before typing. Don't use `fill()` there.
- **Pipeline baseline.** `auth.setup.ts` turns all four stages off and the retrain threshold is 0. Specs that change either must restore it (see `admin/pipeline-settings.spec.ts` `afterEach`).
- **Negative tests need a transport check.** "X is refused and nothing changed" passes just as well on a CSRF 419 or a wrong URL, so those specs also assert the status is not 404/405/419. The staff guard test was mutation-checked (removing `is_admin` from the effective route makes it fail).
- **Stale specs:** three tests in `batch-upload.spec.ts` are `fixme` (page now says "Next Step", folder upload removed). Phase 4 rewrites them.

## Changelog
- **2026-10-15**: Phase 0 + 1. Own app/DB, shared sessions, `E2eSeeder`, auth specs (login, guards, approval, 2FA), `fixme` on three stale digitisation tests, README added.
- **2026-10-15 (later)**: Phase 2. `admin/` specs: users (list/search, create, validation, edit, staff blocked), pipeline settings (toggle, persistence, threshold, guards), WFO import (confirm, bad dirs, pending run), PCD retrain runs (actions per status, wrong-state guards, epoch validation, zip-only import). `E2eSeeder` now seeds two PCD runs. Existing PCD spec's start-button probe given a 2 s timeout.
