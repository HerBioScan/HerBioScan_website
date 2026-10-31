# Page audit: Admin — Pipeline Settings (`/admin/pipeline-settings`)

Same format as [`dashboard.md`](dashboard.md). This is the admin-facing control panel
for the toggles [`DATAFLOW.md`](../DATAFLOW.md) §1 already describes from the
*consuming* side (`PipelineSetting::ocrEnabled()`-style checks gating IQC/CC/OCR/
HerbaScan) — see [`digitisation.md`](digitisation.md)/[`digitisation1.md`](digitisation1.md)
for where the resulting enabled/disabled pills surface on the digitisation pages
themselves. This page is the one place those flags are actually written.

- **Route**: `GET /admin/pipeline-settings` → `AdminPipelineSettingsController::index()` —
  [`routes/web.php:165-167`](../../herbarium_digitisation/routes/web.php#L165), middleware
  `['auth', 'is_admin']`. `POST /admin/pipeline-settings` → `update()` —
  [`routes/web.php:169-171`](../../herbarium_digitisation/routes/web.php#L169), same
  middleware. **`is_admin`** is an alias for
  [`EnsureUserIsAdmin`](../../herbarium_digitisation/app/Http/Middleware/EnsureUserIsAdmin.php)
  (registered in [`bootstrap/app.php:51-53`](../../herbarium_digitisation/bootstrap/app.php#L51)):
  a plain `$request->user()?->role !== 'admin'` check against the `users.role` column —
  **not a 403**, a silent `redirect()->route('dashboard')` for non-admins
  ([`EnsureUserIsAdmin.php:13-15`](../../herbarium_digitisation/app/Http/Middleware/EnsureUserIsAdmin.php#L13)).
- **Component**: [`resources/js/pages/admin/pipeline_settings.tsx`](../../herbarium_digitisation/resources/js/pages/admin/pipeline_settings.tsx)
  — props-only (`iqcEnabled`/`ccEnabled`/`ocrEnabled`/`herbascanEnabled`), no client fetch on mount.
- **Controller**: [`app/Http/Controllers/AdminPipelineSettingsController.php`](../../herbarium_digitisation/app/Http/Controllers/AdminPipelineSettingsController.php)
- **Model**: [`app/Models/PipelineSetting.php`](../../herbarium_digitisation/app/Models/PipelineSetting.php)
  — a **single-row settings table** (not per-user), four boolean columns
  (`iqc_enabled`, `cc_enabled`, `ocr_enabled`, `herbascan_enabled`), cached forever
  under the key `pipeline_settings` and invalidated on every write.

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load]
  --> GET /admin/pipeline-settings
  --> AdminPipelineSettingsController::index()  [line 13]
  --> PipelineSetting::current()  [PipelineSetting.php:33] -- Cache::rememberForever('pipeline_settings', ...)  [Postgres + app cache]
        -- first-ever call creates the row with all four DEFAULTS = true  [line 26-31]
  --> Inertia props {iqcEnabled, ccEnabled, ocrEnabled, herbascanEnabled}
  --> four <Card> toggle rows rendered from a hardcoded `services` array keyed off those props  [pipeline_settings.tsx:118-135]

[User clicks a toggle switch]
  --> toggle(service, current)  [pipeline_settings.tsx:105] -- NO confirmation dialog, fires immediately
  --> router.post('/admin/pipeline-settings', {service, enabled: !current}, {preserveScroll, preserveState})
  --> AdminPipelineSettingsController::update()  [line 25]
  --> validate: service in [iqc,cc,ocr,herbascan], enabled boolean
  --> PipelineSetting::updateToggle($service, $enabled)  [PipelineSetting.php:61]
        --> $setting->update([$column => $enabled])  [Postgres]
        --> Cache::forget('pipeline_settings')  -- next current() call anywhere in the app re-queries fresh
  --> back()  -- Inertia partial reload, same page re-renders with the new prop value
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Page title / subtitle / back-link | i18n strings (`t('admin.pipelineSettings')` etc.) + hardcoded `href="/admin/admin_dashboard"` | Static |
| Four service cards (IQC/CC/OCR/HerbaScan) | Inertia props from `index()`, labels/descriptions from i18n keyed by service | The only real data dependency on this page |
| Toggle switches | Same props; each click is its own `POST`, independent of the others | No batch "save all" — every flip is immediately persisted |
| "Active"/"Disabled" badge | Same props, pure derived UI (`service.enabled ? ... : ...`) | No extra fetch |

## How a flip actually propagates

Confirmed consumers of `PipelineSetting::*Enabled()` elsewhere in the app (not
re-traced in depth here — see the linked page docs):

- `DigitisationIngestionService::` [`iqcEnabled()` at line 88](../../herbarium_digitisation/app/Services/DigitisationIngestionService.php#L88) /
  [`ccEnabled()` at line 147](../../herbarium_digitisation/app/Services/DigitisationIngestionService.php#L147) —
  gates whether a **newly uploaded** image goes through the real IQC/CC leg or
  `autoAcceptWithoutIqc()`/skips CC.
- `DigitisationController::` reads all four at
  [lines 81-84](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L81)
  and [300-303](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L300)
  to drive the enabled/disabled pills on `/digitisation` (see
  [`digitisation.md`](digitisation.md)), and reads `ocrEnabled()`/`herbascanEnabled()`
  again at [lines 559-560](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L559)
  to gate the two `submitAcceptedBatch()` legs (see [`digitisation1.md`](digitisation1.md)).

Because `Cache::forget()` runs synchronously inside `updateToggle()` before `back()`
returns, every one of those call sites sees the new value on its very next read —
**but only for work that hasn't started yet.** A job already dispatched onto the
`iqc`/`cc`/`ocr`/`herbascan` queues before the flip keeps running under whatever
setting was in effect when it was dispatched; nothing here reaches into in-flight
jobs. This is reasoned from the toggle being read at dispatch-decision points only
(not inside the queued job handlers themselves), not reproduced live.

## Failure cases (verified, not hypothetical)

1. **No audit trail.** `updateToggle()` only sets the boolean column and bumps the
   model's own `updated_at` — there is no "changed by user X at time Y" log anywhere
   in this flow. If two admins disagree about who turned OCR off, the only evidence is
   the bare `updated_at` timestamp on the single settings row, which gets overwritten
   by every subsequent toggle of *any* of the four services, not just that one.
2. **No confirmation before a high-blast-radius change.** Disabling OCR or HerbaScan
   here immediately stops `submitAcceptedBatch()` from running that leg for every user
   in the app (see above) — the frontend fires the `POST` the instant the switch is
   clicked, with no "this affects all in-progress and future jobs" warning. Verified
   from `pipeline_settings.tsx:105-116`'s `toggle()` — straight to `router.post`, no
   dialog/confirm step.
3. **Non-admin access degrades to a silent redirect, not an error.** A signed-in
   non-admin hitting either route is bounced to `dashboard` with no flash message
   explaining why ([`EnsureUserIsAdmin.php:13-15`](../../herbarium_digitisation/app/Http/Middleware/EnsureUserIsAdmin.php#L13))
   — indistinguishable from a normal redirect home, which could confuse a demoted
   admin or a mis-typed URL visit. Reasoned from the middleware's code, not reproduced
   live.
4. **`updateToggle()`'s `self::query()->first()` re-fetch can race the cache.** Between
   `Cache::forget()` on one request and the next `current()` call re-priming it, a
   concurrent second toggle request's own `self::query()->first() ?? create(DEFAULTS)`
   call (line 71) reads the DB directly, bypassing the cache entirely for that write —
   functionally fine for a single-row table (no duplicate-row risk, since the `first()
   ?? create()` fallback only fires if the row is truly missing), but worth noting
   there's no DB-level lock around the read-modify-write; two simultaneous toggles of
   *different* services are each independent `update()` calls so won't clobber each
   other's column. Reasoned from code, not reproduced live under real concurrency.

## Shared chrome

Same `<AppSidebar />`/`<AppFooter />` as every other page — see
[`dashboard.md`](dashboard.md)'s "Shared chrome" note.
