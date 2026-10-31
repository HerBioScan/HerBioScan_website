# Page audit: Admin — WFO Import (`/admin/wfo-import`)

Same format as [`dashboard.md`](dashboard.md). Functionally unrelated to the other
`admin-*` pages beyond sharing the `is_admin` gate (see
[`admin-dashboard.md`](admin-dashboard.md) for how that's enforced) — this one loads
World Flora Online (WFO) taxonomic-backbone data that feeds species-name resolution.
Downstream consumer confirmed: `PlantSpeciesResolutionService` (the species-resolution
step in [`DATAFLOW.md`](../DATAFLOW.md) §1 step 6) depends on
[`WfoSpeciesLookupService`](../../herbarium_digitisation/app/Services/WfoSpeciesLookupService.php#L10),
which reads the tables this page populates.

- **Route**: `GET /admin/wfo-import` → `WfoImportController::index()` —
  [`routes/web.php:161-163`](../../herbarium_digitisation/routes/web.php#L161),
  middleware `['auth', 'is_admin']`. `POST /admin/wfo-import` → `store()` —
  [`routes/web.php:173-175`](../../herbarium_digitisation/routes/web.php#L173), same
  middleware.
- **Component**: [`resources/js/pages/admin/wfo_import.tsx`](../../herbarium_digitisation/resources/js/pages/admin/wfo_import.tsx)
  — receives `currentCounts`/`runs` (last 10) as Inertia props; also opens a private
  Reverb/Echo channel for live progress (see graph).

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load]
  --> GET /admin/wfo-import
  --> WfoImportController::index()  [WfoImportController.php:18]
  --> {currentCounts: {names, taxa, synonyms} via WfoName/WfoTaxon/WfoSynonym::count()}  [Postgres]
  --> {runs: WfoImportRun::with('initiator')->latest()->limit(10)->get()->map(...)}  [Postgres]
  --> renders stats cards + recent-runs table

[Mount: subscribe to live progress]
  --> window.Echo.private(`wfo-import.admin.${userId}`)  [wfo_import.tsx:231]
  --> listens for `.WfoImportStatusUpdated`
        -- userId read from `usePage().props.auth.user.user_id` -- if window.Echo isn't
           ready or userId is undefined, this effect no-ops silently (line 230)

[Admin submits a server-side directory path -- NOT a file upload]
  --> form holds only `source_directory` (a filesystem path on the SERVER, not a browser file picker)
  --> Submit -> setConfirmingImport(true)  -- client-only, shows a confirm banner first (no backend call yet)
  --> "Confirm Import" -> POST /admin/wfo-import {source_directory}
  --> WfoImportController::store()  [line 45]
        |-- validates dir exists + contains all 5 of ProcessWfoImportJob::REQUIRED_FILES
        |      (name.tsv, taxon.tsv, synonym.tsv, reference.tsv, typematerial.tsv)  <- else back() with a field error, no job created
  --> WfoImportRun::create({initiated_by, source_directory, genus: 'Dipterocarpus', status: 'pending'})  [Postgres]
        -- genus is HARDCODED in the controller, line 69 -- no genus picker anywhere in the UI
  --> ProcessWfoImportJob::dispatch($run->id)  -- QUEUED, not inline; store() returns immediately with back()->with('runId', ...)

[Queue worker processes the dispatched job]
  --> ProcessWfoImportJob::handle()  [ProcessWfoImportJob.php:31]
  --> re-validates required files (redundant with store()'s check, defends against the dir changing between request and worker pickup)
  --> status='filtering' -> broadcast()
  --> WfoGenusFilter::filter($sourceDir, $filteredDir, 'Dipterocarpus')  [line 51]
        -- streams the full WFO backbone (name.tsv alone is "over a million rows" per its own docblock)
           row-by-row, keeps only genus-matching rows in memory -- see deep-dive
  --> status='importing' -> broadcast()
  --> Artisan::call('wfo:import', [filteredDir])  [line 59] -> ImportWfoData command
        -- full-replace: TRUNCATE wfo_synonyms, wfo_taxa, wfo_names RESTART IDENTITY CASCADE,
           then re-COPY from the filtered TSVs, all in ONE Postgres transaction -- see deep-dive
  --> status='completed' + {name_count, taxon_count, synonym_count} -> broadcast()
        |-- on ANY \Throwable in the whole try block: status='failed' + error_message -> broadcast()  [catch at line 73]
  --> broadcast(WfoImportStatusUpdated)  [PrivateChannel "wfo-import.admin.{initiated_by}"]
        -- wrapped in its own try/catch (lines 106-121): a broadcast failure (e.g. Reverb down) is
           logged and swallowed, never rethrown -- the DB row (source of truth) is unaffected

[Frontend receives WfoImportStatusUpdated]
  --> setLiveStatus({status, errorMessage, nameCount, taxonCount, synonymCount})
  --> renders the appropriate LiveStatusBanner (filtering / importing / completed / failed)
  --> if status is 'completed' or 'failed': router.reload({only: ['currentCounts','runs']})  [line 245]
        -- pulls fresh server data so the stats cards + runs table update without a manual refresh
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Stats cards (Names/Taxa/Synonyms counts) | `currentCounts` Inertia prop, refreshed via `router.reload` on job completion | Reflects the DB's current state at page-load / last reload, not live-updated mid-import |
| Import form (directory path input) | Client-only `useForm` state | **Server-side path, not a file upload** — the admin must know/type a path that already exists on the app server's filesystem |
| Confirm-import banner | Client-only `confirmingImport` state | Shows the current counts that will be replaced, per `t('wfoImport.confirmText', ...)` — a real "are you sure" step, unlike some other admin toggles in this series |
| Live status banner | `WfoImportStatusUpdated` broadcast over a private Echo channel | See graph — degrades to "last known DB state at page load" if the broadcast never arrives (Reverb down, tab not focused when it fired, etc.) |
| Recent runs table | `runs` Inertia prop (last 10, `WfoImportRun` rows) | Includes `error_message` inline for failed runs — a real, visible failure history, not silently dropped |

## Deep-dive: queued, full-replace, and why that's safe here

**Queued, not synchronous.** `store()` only validates and dispatches —
[`ProcessWfoImportJob::dispatch($run->id)`](../../herbarium_digitisation/app/Http/Controllers/WfoImportController.php#L73)
— then returns immediately. All actual work (genus filtering, the Postgres `COPY`
load) happens later on a queue worker. This is the opposite of the identification
page's pattern ([`identification.md`](identification.md)): there, the queued *job's
handler* itself blocks on a synchronous external call; here, the controller doesn't
block on anything beyond a filesystem existence check.

**Full-replace, not merge** —
[`ImportWfoData::handle()`](../../herbarium_digitisation/app/Console/Commands/ImportWfoData.php#L44)
truncates `wfo_synonyms`/`wfo_taxa`/`wfo_names` and reloads from the filtered TSVs,
inside one transaction (`BEGIN`...`COMMIT` wrapping the truncate *and* all three
`COPY`s). This sounds riskier than it is: `wfo_names.id` is declared
`$table->string('id')->primary()`
([`create_wfo_names_table.php:15`](../../herbarium_digitisation/database/migrations/2026_08_04_000001_create_wfo_names_table.php#L15))
— a **WFO-assigned, globally stable string identifier** (e.g. `wfo-0000012345`), not a
Postgres serial. `RESTART IDENTITY` is a no-op on these tables (no backing sequence),
and nothing elsewhere in the app stores a foreign key into `wfo_names`/`wfo_taxa` —
`plant_species` has no such column (checked its migration and
`plant_species_attribute`'s, which only FKs `plant_id`). The only integration point is
`WfoSpeciesLookupService` doing a live name-string lookup at request time, not a
stored reference. Net effect: a reimport is safe to run repeatedly, and because the
truncate and reload share one transaction, no concurrent reader can ever see the
tables mid-empty.

**Scale handling**: `WfoGenusFilter::filter()`
([`WfoGenusFilter.php:9-11`](../../herbarium_digitisation/app/Services/WfoGenusFilter.php#L9))
explicitly streams the full backbone row-by-row rather than loading it whole — its own
docblock notes `name.tsv` alone can be over a million rows. `ImportWfoData` loads via
native `pg_query`/`COPY` (not Eloquent/PDO — the command errors out at start if the
`pgsql` extension isn't loaded, since `COPY ... FORMAT csv` isn't reachable through
PDO) straight from a session-scoped `TEMP` staging table, so the Laravel app process
never holds the full dataset in memory either.

**Genus is hardcoded.** `WfoImportController::store()` sets
[`'genus' => 'Dipterocarpus'`](../../herbarium_digitisation/app/Http/Controllers/WfoImportController.php#L69)
unconditionally — there's no genus field anywhere in `wfo_import.tsx`. This importer
is currently single-purpose for this project's one genus of interest; using it for
any other genus would require a code change, not a UI option.

## Failure cases (verified, not hypothetical)

1. **Missing TSV file(s) → no job created, inline form error.** `store()` checks all
   five of `ProcessWfoImportJob::REQUIRED_FILES` exist in the given directory before
   creating a `WfoImportRun` at all — [`WfoImportController.php:53-64`](../../herbarium_digitisation/app/Http/Controllers/WfoImportController.php#L53).
   Caught before any queue work, surfaced as a field error on the form.
2. **Directory removed/changed between submit and worker pickup → job fails cleanly.**
   `ProcessWfoImportJob::handle()` re-checks the same required files
   ([`ProcessWfoImportJob.php:40-43`](../../herbarium_digitisation/app/Jobs/ProcessWfoImportJob.php#L40))
   and throws into the catch block, setting `status='failed'` with the exception
   message persisted to `error_message` and shown in the runs table. Reasoned from
   code, not reproduced live.
3. **A source TSV missing an expected column → import fails mid-load, prior tables
   already truncated within the same transaction roll back together.** `ImportWfoData::loadTable()`
   diffs the file's own header row against `FINAL_COLUMNS` and throws if a required
   column is absent ([`ImportWfoData.php:104-107`](../../herbarium_digitisation/app/Console/Commands/ImportWfoData.php#L104));
   since the whole command runs inside one `BEGIN`/`COMMIT`, a failure on (say) the
   third file's load rolls back the truncate and the first two `COPY`s too — the
   `wfo_*` tables end up untouched, not half-loaded. Reasoned from code.
4. **Broadcast failure never surfaces to the admin as an error.** If Reverb is down
   when `broadcast()` fires, the exception is caught and only `Log::warning`'d
   ([`ProcessWfoImportJob.php:116-120`](../../herbarium_digitisation/app/Jobs/ProcessWfoImportJob.php#L116))
   — the admin's live status banner simply never updates, with no visible indication
   that this happened (vs. the job actually failing). The DB-backed runs table is
   still correct on next reload; only the *live* signal is silently lost.
5. **`window.Echo`/`userId` unavailable → no live updates at all, no fallback poll.**
   If the Echo client hasn't initialized yet or `auth.user.user_id` is momentarily
   undefined at mount, the subscription effect simply returns
   ([`wfo_import.tsx:230`](../../herbarium_digitisation/resources/js/pages/admin/wfo_import.tsx#L230))
   — there's no polling fallback, so the admin only learns the outcome by manually
   reloading the page to see the runs table. Reasoned from code, not reproduced live.

## Shared chrome

Same `<AppSidebar />`/`<AppFooter />` as every other page — see
[`dashboard.md`](dashboard.md).
