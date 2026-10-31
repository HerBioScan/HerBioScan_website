# Page audit: Species Detail (`/species/{plantId}`)

Same format as [`dashboard.md`](dashboard.md). This page is the drill-down target from
the `/species` catalogue — see [`species.md`](species.md) for the upstream grid/list
this is linked from (not re-derived here). Its own herbarium-sheet cards link onward
to `/plant-details?sheet_id=...` — see [`plantdetail.md`](plantdetail.md) for that
hand-off (also not re-traced here).

- **Route**: `GET /species/{plantId}` → `SpeciesController::show()` —
  [`routes/web.php:52`](../../herbarium_digitisation/routes/web.php#L52), `auth`-gated.
  Full server-side Inertia props — no client-side data fetching on this page at all.
- **Component**: [`resources/js/pages/user/species-detail.tsx`](../../herbarium_digitisation/resources/js/pages/user/species-detail.tsx)
  — 718 lines, purely read-only (no POST/PATCH anywhere in the file).
- **Controller**: [`app/Http/Controllers/SpeciesController.php:256-341`](../../herbarium_digitisation/app/Http/Controllers/SpeciesController.php#L256)
  (`show()` only — `index()`/`paginatedSpecies()`/`paginatedSpecimens()` belong to
  [`species.md`](species.md)'s scope, not this page's).

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load, GET /species/{plantId}]
  --> SpeciesController::show($plantId)  [SpeciesController.php:256]
  --> PlantSpecies::find($plantId)  [Postgres]
        |-- not found --> Inertia::render('user/species-detail', {species: null, herbariumSheets: [], identificationRequests: [], synonyms: null, measurementAverages: []})
        |       --> component renders a clean "not found" message + back button, NOT a 404 (see Failure #1)
        |-- found, continues below
  --> herbarium_sheets JOIN institutions WHERE plant_id = ...  [Postgres]
        -- ordered by collection_date desc, every sheet for this species, no pagination in SQL
  --> PlantMeasurementAggregationService::samplesBySheetIds($sheetIds)  [Postgres, plant_measurements joined via each job's lowest-image_id "primary" image]
        --> per-sheet measurements attached inline (one row per component_type: whole_leaf/blade/petiole)
  --> each sheet's thumbnail/original resolved via signedUrl()  [SeaweedFS, presigned, Cache::remember 10min for a 15min URL]
  --> $plant->thumbnail_url = first (most recent) sheet's resolved thumbnail  [line 308]
  --> binomial($plant->scientific_name)  -- genus + epithet, strips authorship
  --> IdentificationRequest::where(predicted_species LIKE binomial% OR corrected_species LIKE binomial%)  [Postgres]
        -- then a PHP-side ->filter() re-checks exact binomial() equality  <- the LIKE alone would false-positive on e.g. "Ficus benjaminiana" matching a "Ficus benjamina" prefix; the PHP filter is the real guard
  --> glob(public_path('images/species/Genus_epithet_*.png'))  [local filesystem, not DB -- see deep-dive]
  --> WfoSpeciesLookupService::check($plant->scientific_name)  [Postgres: wfo_names/wfo_taxa, see deep-dive]
  --> PlantMeasurementAggregationService::averagesByPlantIds([$plant_id])  [Postgres, same measurement tables, averaged not per-sample]
  --> Inertia::render('user/species-detail', {species, referenceImages, herbariumSheets, identificationRequests, synonyms, measurementAverages})
  --> component splits herbariumSheets/identificationRequests into client-side pages of 8  [line 373-374, 399-402]
        -- both lists arrive WHOLE over the wire every load; see Failure #2 for why (comment at line 371-372: identification list can't be paged in SQL since it's filtered in PHP)

[User clicks a herbarium-sheet card]
  --> <Link href="/plant-details?sheet_id={id}">  [line 568]  -- hand-off, see plantdetail.md

[User clicks an identification-request card]
  --> <Link href="/identification/{req.id}">  [line 658]  -- the `/identification/{id}` variant already traced in identification.md; req.id is an `identification_requests.id`, consistent with that doc's finding
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Back button | Pure client nav (`window.history.back()`) | No fetch |
| Sample image + core info grid (name, sheet/record counts, synonyms) | `species`/`herbariumSheets.length`/`identificationRequests.length`/`synonyms` props | The 3 "avg leaf ..." stat cards here only read `measurementAverages.whole_leaf` — see deep-dive, a species with only blade/petiole data shows "—" here despite having real numbers lower down |
| Reference images grid | `referenceImages` prop — filesystem glob, not a DB table | See deep-dive; only rendered `if (referenceImages.length > 0)`, no empty state needed |
| "Species averages" section | `measurementAverages` prop, all present component types | This is the one place ALL component types (not just `whole_leaf`) are shown |
| Digitised sheets grid | `herbariumSheets` prop, client-paginated (8/page) | Links out to `/plant-details?sheet_id=...` per card |
| Identification requests grid | `identificationRequests` prop, client-paginated (8/page) | Links out to `/identification/{id}` per card |

## Deep-dive: synonyms and measurement averages

- **Synonyms** — [`WfoSpeciesLookupService::check()`](../../herbarium_digitisation/app/Services/WfoSpeciesLookupService.php#L14)
  looks up the species' scientific name against the imported WFO backbone
  (`wfo_names`/`wfo_taxa` — populated by [`admin-wfo-import.md`](admin-wfo-import.md)'s
  import, exact-name match first, falling back to a genus+epithet match if no exact
  hit). Returns one of three statuses per match: `ACCEPTED` (this name is the
  currently-accepted one; any other names that are synonyms of the same taxon are
  listed as siblings), `SYNONYM` (this name is itself outdated; the component shows
  which accepted name(s) it maps to, plus sibling synonyms of *that* accepted taxon),
  or `UNPLACED` (found in WFO but with no taxon linkage either way). The frontend only
  ever reads `matches[0]` ([`species-detail.tsx:394`](../../herbarium_digitisation/resources/js/pages/user/species-detail.tsx#L394))
  — if WFO data has more than one match for a name (possible, since the fallback path
  matches on genus+epithet regardless of rank/author), every match after the first is
  silently dropped. Not reproduced live, but a direct read of the single-element
  access — a legitimate ambiguous-name case would just show the first result with no
  indication others exist.
- **Measurement averages** — `PlantMeasurementAggregationService` draws from the
  `plant_measurements` table, joined to `herbarium_sheets` via each digitisation job's
  lowest-`image_id` ("primary") image — the same one-representative-image-per-job
  convention [`PlantMeasurementSeeder`](../../herbarium_digitisation/app/Services/PlantMeasurementAggregationService.php#L106-L109)'s
  comment says is shared with `DigitisationController::outputs()`. These are
  per-sample leaf/blade/petiole measurements captured during HerbaScan segmentation
  (see [`MODULE_ARCHITECTURE/HERBASCAN.md`](../MODULE_ARCHITECTURE/HERBASCAN.md) for
  how they're produced — not re-derived here). `averagesByPlantIds()` groups by
  `component_type` and averages `perimeter`/`area`/`aspect_ratio` across every sample
  of this species; `samplesBySheetIds()` (used for the per-sheet cards) returns the
  raw, un-averaged per-sheet values instead.
- **No distribution-model data on this page at all.** Unlike `/plant-details`
  (`DetailsController::show()`, see [`plantdetail.md`](plantdetail.md)), `show()` here
  never calls `SpeciesDistributionModel::toDistributionPayload()` — there is no SDM
  suitability-map preview anywhere on the species-detail page, confirmed by reading
  the full prop list Inertia actually receives ([lines 333-340](../../herbarium_digitisation/app/Http/Controllers/SpeciesController.php#L333)).

## Failure cases (verified, not hypothetical)

1. **Species not found degrades cleanly, but with no distinct signal from a typo.**
   An invalid `/species/99999999` still returns **HTTP 200** with `species: null`;
   the component shows a "not found" message and a back button
   ([lines 376-392](../../herbarium_digitisation/resources/js/pages/user/species-detail.tsx#L376)).
   Nothing distinguishes "this plant_id never existed" from any other reason the
   props came back empty — not a crash, but also not a `404` a monitoring/error
   dashboard would ever see.
2. **Both specimen lists transfer in full on every load, with no cap.** The code's
   own comment ([lines 371-372](../../herbarium_digitisation/resources/js/pages/user/species-detail.tsx#L371))
   explains why `identificationRequests` can't be paged in SQL (it's filtered by a
   PHP-side binomial re-check after the DB query), but `herbariumSheets` has no such
   constraint and still isn't paginated server-side either — a species with hundreds
   of digitised sheets sends every one of them, each with a freshly-signed SeaweedFS
   URL, on every single page view. Reasoned from code; not load-tested here.
3. **Top-of-page measurement stats silently ignore non-`whole_leaf` data.** The four
   "avg leaf ..." `InfoItem`s in the main info grid hardcode `measurementAverages.whole_leaf`
   ([lines 444-467](../../herbarium_digitisation/resources/js/pages/user/species-detail.tsx#L444)).
   A species whose only measured samples are `blade`/`petiole` (no `whole_leaf` rows)
   shows `—` in all four cards even though the "Species averages" section further down
   the same page displays real numbers for those other component types. Not a crash,
   just an inconsistent "no data" signal at the top of the page.
4. **Synonym lookup silently drops ambiguous matches.** Per the deep-dive above — only
   `matches[0]` is ever read; reasoned from code, not reproduced with an actual
   ambiguous WFO name.

## Shared chrome

Same `<AppSidebar />`/`<AppFooter />` as every other page — see
[`dashboard.md`](dashboard.md)'s "Shared chrome" note.
