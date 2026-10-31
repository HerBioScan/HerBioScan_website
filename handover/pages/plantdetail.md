# Page audit: Plant/Specimen Detail (`/plant-details`)

Same format as [`dashboard.md`](dashboard.md). This doc also closes a gap
[`DATAFLOW.md`](../DATAFLOW.md) flagged under "Known gaps": *"`DetailsController.php`'s
exact role in the SDM bridge — references SDM data but wasn't read in detail"* — see
the `distributionModel` prop below, which is this controller's only SDM touchpoint.
Companion for colour-correction terminology (`cc_decision`, corrected/uncorrected):
[`MODULE_ARCHITECTURE/COLOUR_CORRECTION.md`](../MODULE_ARCHITECTURE/COLOUR_CORRECTION.md).

**Two routes render the same component; one is dead.**

- **Live route**: `GET /plant-details` → `DetailsController::show()` —
  [`routes/web.php:212`](../../herbarium_digitisation/routes/web.php#L212), inside a
  bare `auth` group ([opens line 202](../../herbarium_digitisation/routes/web.php#L202))
  whose own comment states the intent plainly: *"a guest could read every specimen...
  every page that calls them is already behind `auth`"* — i.e. **no per-sheet
  ownership check by design**, unlike the IDOR found on digitisation jobs in
  [`digitisation1.md`](digitisation1.md) (herbarium specimens are a shared collection,
  not a user-owned resource). Reads `sheet_id` from the query string
  (`?sheet_id=...`). Every in-app link goes here — confirmed by grep:
  `dashboard.tsx:855`, `stats.tsx:1453`, `species.tsx:1649,1714`,
  `species-detail.tsx:568`, `components/SpecimenDetailPanel.tsx:329`.
- **Dead route**: `Route::inertia('/plantdetail', 'user/plantdetail')` (no hyphen) —
  [`routes/web.php:49`](../../herbarium_digitisation/routes/web.php#L49), first `auth`
  group. **Linked from nowhere in the codebase** (grepped `resources/js` for both
  spellings — only `/plant-details` hits). Passes zero props, and the component does
  no client-side fetch either, so a direct visit renders with `plant` `undefined` —
  which the component's own `!plant` guard (see below) handles cleanly, just with no
  real content. Not a crash risk, just an orphaned alias nobody uses.
- **Component**: [`resources/js/pages/user/plantdetail.tsx`](../../herbarium_digitisation/resources/js/pages/user/plantdetail.tsx) — 1131 lines. `usePage().props` → `{ plant, distributionModel, editHistory }`, all server-rendered, no client fetch.
- **Streamed-original route**: `GET /api/herbarium-sheets/{sheetId}/original-preview` → `originalPreview()` — [`routes/web.php:213-214`](../../herbarium_digitisation/routes/web.php#L213), same `auth` group, same no-ownership-check posture — any authenticated user can stream any sheet's pre-colour-correction original by guessing a `sheetId`, since the handler only checks the file exists on disk, nothing else ([`DetailsController.php:120-139`](../../herbarium_digitisation/app/Http/Controllers/DetailsController.php#L120)). Consistent with the page's own shared-collection model above, not a new gap.

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load, ?sheet_id=N]
  --> GET /plant-details
  --> DetailsController::show()  [DetailsController.php:16]
  --> herbarium_sheets LEFT JOIN institutions LEFT JOIN extract_job_images  [Postgres]
        -- left joins deliberately, so a sheet with a dangling institution_id
           still returns a row instead of vanishing behind an inner join
  --> if found:
        |-- has_corrected_version = (cc_decision === 'corrected' && sheet_uncorrected_path !== null)
        |-- sheet_original_path/sheet_thumbnail_path -> Storage::disk('s3')->temporaryUrl(+15min)  [SeaweedFS, presigned]
        |-- sheet_uncorrected_path -> route('herbarium-sheets.original-preview', sheetId)   <- NOT presigned, a streamed Laravel route (local disk path, can't go through S3 temporaryUrl)
        |-- if plant_id: SpeciesDistributionModel::where('plant_id', ...)->toDistributionPayload($disk)
        |-- HerbariumSheetEdit::where('sheet_id', ...)->orderByDesc('edited_at')->with('editor')  [Postgres]  -- full correction trail, newest first
  --> Inertia::render('user/plantdetail', {plant, distributionModel, editHistory})
  --> if !plant: clean "not found" empty state (2nd identical guard right after is dead, see deep-dive)
  --> else: image panel (zoom + corrected/original toggle if has_corrected_version) + metadata grid + edit-history list + distribution-model mini-map (SuitabilityMapLayer, same component species-distribution.md documents)

[User toggles "View Original" on a colour-corrected sheet]
  --> <img src> swaps client-side to plant.sheet_uncorrected_path  -- already resolved at page-load, no extra request fired by the toggle itself
  --> that URL IS a real HTTP request the browser makes when the <img> re-renders:
  --> GET /api/herbarium-sheets/{sheetId}/original-preview
  --> DetailsController::originalPreview()  [DetailsController.php:120]
  --> UploadStorageService::absolutePath(sheet_uncorrected_path)  [local disk]
  --> response()->file(...)  -- 404 JSON if path missing or file absent on disk

[User clicks "Annotate" (if plant.sheet_id present)]
  --> router navigates to /manual-annotation?sheet_id=N  -- separate page/route, out of scope here
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Specimen image + zoom/pan controls | `plant.sheet_original_path`/`sheet_image_path`, presigned SeaweedFS URL | Falls back to a generated "not found" placeholder image on `onError` |
| Corrected/Original toggle | `plant.has_corrected_version` + `sheet_uncorrected_path` (streamed route, not presigned) | Only rendered when a corrected version actually exists |
| Specimen metadata grid (species, family, collector, country, dates, institution, address, habitat, locality, description) | All from the one `herbarium_sheets`/`institutions` query — every column is actually rendered, no unused fields found | Each field has a `common.notAvailable`/`common.unknown` fallback for nulls |
| "Annotate" link | `plant.sheet_id` | Pure navigation handoff to `/manual-annotation`, not traced further here |
| Edit history list | `editHistory` prop (`HerbariumSheetEdit` rows) | Clean empty state (`plantDetail.noEdits`) when empty; per-entry diff rendering (`old → new`) per changed column |
| Predicted-habitat mini-map | `distributionModel` prop (`SpeciesDistributionModel::toDistributionPayload()`) | Only rendered `if (distributionModel)` — i.e. only when the sheet resolved to a `plant_id` that has an SDM model; reuses `SuitabilityMapLayer`/`OccurrencePointsLayer`, already documented in [`species-distribution.md`](species-distribution.md) |

## Deep-dive: ~230 lines of genuinely unreachable dead code

[`plantdetail.tsx`](../../herbarium_digitisation/resources/js/pages/user/plantdetail.tsx)
has exactly three `return (` statements in its whole render function:

- [Line 427](../../herbarium_digitisation/resources/js/pages/user/plantdetail.tsx#L427) — `if (!plant) return (<...not found...>)`
- [Line 471](../../herbarium_digitisation/resources/js/pages/user/plantdetail.tsx#L471) — **the exact same condition, `if (!plant)`, again**, whose body (through [line 703](../../herbarium_digitisation/resources/js/pages/user/plantdetail.tsx#L703)) is a full second copy of the image + metadata panel (`<SpecimenLayout>` at [line 494-699](../../herbarium_digitisation/resources/js/pages/user/plantdetail.tsx#L494)) — a simpler variant missing the zoom controls, the corrected/original toggle, and the "Annotate" link that the real version has.
- [Line 705](../../herbarium_digitisation/resources/js/pages/user/plantdetail.tsx#L705) — the actual, reachable main render (full-featured `<SpecimenLayout>` at [727-1022](../../herbarium_digitisation/resources/js/pages/user/plantdetail.tsx#L727)).

Nothing mutates `plant` between lines 427 and 471 (no `await`, no state update, no
re-render boundary), so the second `if (!plant)` can **never** be true given the first
one already returned — this entire block is unreachable, dead on arrival. It also
would have thrown (`Cannot read properties of null/undefined`, reading
`plant.sheet_original_path` etc.) had it ever somehow executed with a falsy `plant` —
harmless only because it's unreachable. Reads like a leftover first draft that was
never deleted once the fuller version below it was written. Low priority to fix (zero
runtime impact), but worth a cleanup pass given its size (~20% of the file).

## Failure cases (verified, not hypothetical)

1. **Missing/invalid `sheet_id` → clean empty state, not an error page.**
   `DetailsController::show()` logs a warning (`Log::warning`,
   [lines 20-22](../../herbarium_digitisation/app/Http/Controllers/DetailsController.php#L20)
   and [61-63](../../herbarium_digitisation/app/Http/Controllers/DetailsController.php#L61))
   but still returns `Inertia::render(..., ['plant' => null, ...])` with a `200`. The
   frontend's `!plant` guard (line 427) renders a translated "not found" message plus
   a `console.error` pointing at the offending `sheet_id` from the query string.
   Verified from code; not reproduced live in this audit.
2. **Any authenticated user can stream any sheet's uncorrected original by ID.**
   `originalPreview()` does a bare `DB::table('herbarium_sheets')->where('sheet_id',
   $sheetId)->value(...)` with no ownership/role check — consistent with this page's
   whole shared-collection design (see metadata bullets), not a page-specific bug, but
   worth stating plainly since similar-looking endpoints elsewhere in the app (e.g.
   digitisation jobs) deliberately do check ownership.
3. **Presigned S3 URLs expire after 15 minutes** (`sheet_original_path`/
   `sheet_thumbnail_path`) — same class of issue as every other presigned-URL page in
   this series (`dashboard.md` failure #4, `species-distribution.md` failure #3): a
   tab left open long enough will see the main specimen image start 403ing, with no
   re-fetch-on-expiry logic. The streamed `sheet_uncorrected_path` route is unaffected
   (it's a Laravel route, not a presigned URL, so it never expires this way).
4. **A sheet missing `sheet_original_path`/`sheet_image_path` entirely shows a clean
   "no image" state** (`NoImageState`, [line 816-820](../../herbarium_digitisation/resources/js/pages/user/plantdetail.tsx#L816)) rather than a broken `<img>` — verified from code.

## Shared chrome

Same `<AppSidebar />`/`<AppFooter />` as every other page — see
[`dashboard.md`](dashboard.md)'s "Shared chrome" note.
