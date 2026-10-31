# Page audit: Species Occurrence / Distribution (`/species-distribution`)

Same format as [`dashboard.md`](dashboard.md). Companion to [`DATAFLOW.md`](../DATAFLOW.md)
§3 (covers the sdm_pipeline→DB bridge this page's endpoints read from) and
[`MODULE_ARCHITECTURE/SDM_PIPELINE.md`](../MODULE_ARCHITECTURE/SDM_PIPELINE.md).

- **Route**: `Route::inertia('/species-distribution', 'user/speciesdistribution')` —
  `routes/web.php`, `auth`-gated (first group).
- **Component**: [`resources/js/pages/user/speciesdistribution.tsx`](../../herbarium_digitisation/resources/js/pages/user/speciesdistribution.tsx)
  — a Leaflet map + control panel, no server-side props (same pattern as the homepage:
  everything comes from client-side fetches after mount).

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Species <select>, on mount]
  --> GET /api/species-distribution
  --> SpeciesDistributionController::index()
  --> SpeciesDistributionModel::query()->whereNotNull('plant_id')->with('plantSpecies')  [Postgres]
  --> JSON [{plant_id, species_binomial, ensemble_auc, ensemble_tss}]
  --> setSpecies() + auto-select species[0].plant_id
  --> <select> options populated

[selectedPlantId changes]
  --> GET /api/species-distribution/{plant}
  --> SpeciesDistributionController::show()
  --> SpeciesDistributionModel::toDistributionPayload($disk)
        |-- bounds, occurrencePoints, metrics   <- DB JSON columns, written once by `sdm:publish` (DATAFLOW.md §3), not re-fetched from sdm_pipeline live
        |-- urls.tif.{continuous,binaryTss,binaryRoc,uncertainty}   <- backend signs all 4 variants (null if the matching DB path column is empty); see deep-dive below for why only 1 of 4 ever reaches the map
        |      --> Storage::disk($disk)->temporaryUrl(path, +15min)   [SeaweedFS, presigned]
        |-- futureScenarios[].url  --> same temporaryUrl() per SpeciesFutureProjection row
  --> setDistribution()
  --> <SuitabilityMapLayer> | <SwipeCompareLayer> | <ChangeMapLayer>  (mode/view-dependent)
        --> fetch(presigned .tif url)
        --> parseGeoraster()            [npm: georaster]
        --> new GeoRasterLayer({...})   [npm: georaster-layer-for-leaflet]
        --> georasterCache (in-memory Map, capped) -- re-toggling view/scenario reuses the parsed raster, no re-fetch
  --> <OccurrencePointsLayer points={distribution.occurrencePoints}>
        -- renders directly from the DB JSON already in `distribution`, no extra request

[User clicks the map]
  --> handleMapClick(lat, lng)
  --> GET /api/environmental-conditions?lat=..&lng=..
  --> EnvironmentalConditionController::show()  [EnvironmentalConditionController.php:39]
  --> cachedLookupFiles(): downloads `{prefix}/env_lookup/predictors_lookup.{bin,json}` once from
      `Storage::disk(SDM_OUTPUTS_DISK)` (same disk/prefix convention as the suitability rasters,
      published by `sdm:publish`) into `storage/app/sdm-env-lookup/`, then reuses that local
      copy indefinitely — no refresh when the grid is re-published  [line 146]
  --> readCell(): lat/lng -> grid col/row via the sidecar's affine transform
      (`floor((lng-origin_x)/pixel_width)`, `floor((lat-origin_y)/pixel_height)`), then one
      fseek()+fread() of 36 bytes (9 float32 bands, pixel-interleaved on purpose so one
      cell's bands are contiguous) — no R, no subprocess, no live raster read  [line 84]
        -- 500 if the lookup was never published (cachedLookupFiles() returns null, line 47);
           422 if the point is outside the grid bounds or every band is NaN, e.g. open ocean
           (readCell() returns null, line 56)
  --> JSON {variables: [{code, label, unit, value}]}   (per-band NaN dropped, line 132)
  --> setEnvQuery() --> control panel's "Environmental Conditions" list + <CircleMarker> on the map
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Species `<select>` dropdown | `GET /api/species-distribution` | Options show `species_binomial` only. `ensemble_auc`/`ensemble_tss` come back in the same payload but are **never rendered anywhere in this component** — fetched, unused, same dead-data pattern as the homepage's unread `recent` field ([`dashboard.md`](dashboard.md)) |
| Suitability raster (`<SuitabilityMapLayer>` / `<SwipeCompareLayer>` / `<ChangeMapLayer>`) | `distribution.urls.tif.continuous` (presigned, from the per-species fetch) | See deep-dive below — the backend signs 4 raster variants, the frontend type/UI only ever reads `continuous` |
| Occurrence points overlay (red dots) | `distribution.occurrencePoints`, same per-species JSON | No extra request — rendered directly from data already in `distribution` |
| Current/Future mode toggle + period/emissions/GCM pickers | `distribution.futureScenarios[]`, same per-species JSON | Pure client-side filtering of an already-fetched scenario list (`updatePeriod`/`updateSsp`/`updateGcm`) — no network call per toggle |
| Legend (`<SuitabilityLegend>` / `<ChangeLegend>`) | Static — computed client-side from the selected mode/accent color | No data dependency |
| Environmental Conditions panel + `<CircleMarker>` | `GET /api/environmental-conditions?lat=&lng=` on map click | See the dedicated dataflow block above — reads the precomputed lookup grid, not a live raster |
| "Reset View" button | Pure client state (`resetSignal`) | Static — no fetch, just re-triggers `FitDistributionBounds`'s effect |

## Deep-dive: the raster-variant mismatch (backend vs. frontend, re-verified)

`SpeciesDistributionModel::toDistributionPayload()`
([`app/Models/SpeciesDistributionModel.php:86-112`](../../herbarium_digitisation/app/Models/SpeciesDistributionModel.php#L86))
signs **all four** raster variants every response —
`continuous`, `binaryTss`, `binaryRoc`, `uncertainty` (each `null` only if its DB path
column is empty). The API is not the limiting factor. The frontend is: `SuitabilityDistribution`'s
type in
[`components/SuitabilityMapLayer.tsx:21-26`](../../herbarium_digitisation/resources/js/components/SuitabilityMapLayer.tsx#L21)
declares `urls: { tif: { continuous: string | null } }` — the other three keys are
simply never typed or read, so even when the backend sends them, nothing on this page
renders them. `README_MASTER.md`'s description of a 4-way Continuous/Binary
TSS/Binary ROC/Uncertainty switch describes the data model correctly; it's the UI that
never implements the switch.

## Failure cases (verified, not hypothetical)

1. **`/api/environmental-conditions` returns 500 until the env lookup is generated and
   published for this disk/prefix.** The grid, `{prefix}/env_lookup/`, is not part of
   the base downloaded SDM outputs; it's generated by
   `sdm_pipeline/scripts/export_env_lookup.py` from `sdm_pipeline/data/env/predictors_full.tif`
   and uploaded by `sdm:publish`. Until both files exist on `Storage::disk(SDM_OUTPUTS_DISK)`,
   `cachedLookupFiles()` returns `null` and the endpoint answers
   `{"error": "Environmental data is not published yet ..."}`, 500
   ([line 47-51](../../herbarium_digitisation/app/Http/Controllers/EnvironmentalConditionController.php#L47)).
   **Re-verified live on this machine** (not a stale carry-forward): `predictors_full.tif`
   is present at `sdm_pipeline/data/env/predictors_full.tif` (~1.8GB), `scripts/export_env_lookup.py`
   exists, its output pair exists at `sdm_pipeline/outputs/env_lookup/predictors_lookup.{bin,json}`,
   root-level `fetch_models.py --sdm` lists `sdm_pipeline/data/env/predictors_full.tif` as a
   plain-file fetch target (line ~255), `.env` has `SDM_OUTPUTS_DISK=s3`/`SDM_OUTPUTS_PREFIX=sdm`,
   and the Laravel-side local cache
   (`herbarium_digitisation/storage/app/sdm-env-lookup/predictors_lookup.{bin,json}`) is already
   populated — which `cachedLookupFiles()` only writes after confirming both files exist on the
   `s3` disk, so this endpoint is confirmed working on this machine today. Any machine that hasn't
   run that one-time `fetch_models.py --sdm` → `export_env_lookup.py` → `sdm:publish` chain (or
   doesn't share this one's SeaweedFS/DB) will still see the clean 500 above rather than a crash.
2. **The downloaded grid is cached forever.** `storage/app/sdm-env-lookup/` is filled on the
   first request and never refreshed — re-publishing a changed grid has no effect until
   that local directory is deleted (confirmed from `cachedLookupFiles()`'s logic: it only
   downloads when the local files are *absent*, never compares freshness).
3. **Presigned raster URLs expire after 15 minutes.** Same class of bug as the homepage
   gallery ([`dashboard.md`](dashboard.md) failure #4) — this page is plausibly left
   open *longer* (comparing scenarios, toggling swipe/change views), so a stale
   `distribution` object's `.tif` URLs will start 403ing mid-session with no
   re-fetch-on-expiry logic.
4. **Species-list `EmptyState` can flash incorrectly.** `species.length === 0 && !loading`
   gates the "no models" message (line ~1015), but `loading` is never set `true` during
   the *species-list* fetch (`useEffect` at line 785) — only the per-species
   `distribution` fetch toggles `loading`. On a slow connection, the empty-state message
   can flash briefly before `/api/species-distribution` resolves, even when models do
   exist. Cosmetic, not data-breaking.
5. **No distribution model for the selected species → clean 404**, not a crash:
   `SpeciesDistributionController::show()` does `abort_unless($model !== null, 404, ...)`
   ([line 29](../../herbarium_digitisation/app/Http/Controllers/SpeciesDistributionController.php#L29)).
   Frontend doesn't special-case this response beyond the generic `.finally()` clearing
   `loading` — a 404 just leaves `distribution` as whatever it was previously (stale map)
   rather than clearing it. Worth confirming whether that's the intended UX.

## Shared chrome

Same `<AppSidebar />` as every other page — not re-traced here, see `dashboard.md`.
