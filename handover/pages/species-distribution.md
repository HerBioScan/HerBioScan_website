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
        |-- urls.tif.continuous   <- ONLY field that exists (SuitabilityMapLayer.tsx:25);
        |      no binaryTss/binaryRoc/uncertainty variant in the type or API, despite
        |      README_MASTER.md describing a 4-way raster-type switch (see table below)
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
  --> EnvironmentalConditionController::show()
<<<<<<< Updated upstream
  --> cachedLookupFiles(): downloads outputs/env_lookup/predictors_lookup.{bin,json} once from
      SDM_OUTPUTS_DISK/SDM_OUTPUTS_PREFIX (published by `sdm:publish`) into storage/app/sdm-env-lookup/,
      then reuses that local copy indefinitely (no refresh when the grid is re-published)
  --> readCell(): lat/lng -> grid cell, one fseek() + one 36-byte fread() (9 float32 bands)
        -- no R, no subprocess. 500 if the lookup was never published, 422 if the point is outside the grid
  --> JSON {variables: [{code, label, unit, value}]}   (NaN bands dropped)
=======
  --> cachedLookupFiles() -- downloads scripts/export_env_lookup.py's two
        published outputs (predictors_lookup.bin + .json, SDM_OUTPUTS_DISK/
        SDM_OUTPUTS_PREFIX, same convention as the suitability rasters) to
        storage/app/sdm-env-lookup/ on first request, cached indefinitely after
  --> readCell() -- lat/lng -> grid col/row via the sidecar's affine transform,
        one fseek()+fread() of 36 bytes (9 float32s, pixel-interleaved on
        purpose) from the local cached .bin -- no R, no subprocess, no live
        raster read
  --> JSON {variables: [{code, label, unit, value}]}
>>>>>>> Stashed changes
  --> setEnvQuery() --> control panel's "Environmental Conditions" list + <CircleMarker> on the map
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Species `<select>` dropdown | `GET /api/species-distribution` | Options show `species_binomial` only. `ensemble_auc`/`ensemble_tss` come back in the same payload but are **never rendered anywhere in this component** — fetched, unused, same dead-data pattern as the homepage's unread `recent` field ([`dashboard.md`](dashboard.md)) |
| Suitability raster (`<SuitabilityMapLayer>` / `<SwipeCompareLayer>` / `<ChangeMapLayer>`) | `distribution.urls.tif.continuous` (presigned, from the per-species fetch) | [`SuitabilityMapLayer.tsx:25`](../../herbarium_digitisation/resources/js/components/SuitabilityMapLayer.tsx#L25) — `urls.tif` has **only** a `continuous` field, no `binaryTss`/`binaryRoc`/`uncertainty` variant anywhere in the type or the API response. README_MASTER.md's "switch Continuous / Binary TSS / Binary ROC / Uncertainty" description does not match what this page actually implements |
| Occurrence points overlay (red dots) | `distribution.occurrencePoints`, same per-species JSON | No extra request — rendered directly from data already in `distribution` |
| Current/Future mode toggle + period/emissions/GCM pickers | `distribution.futureScenarios[]`, same per-species JSON | Pure client-side filtering of an already-fetched scenario list (`updatePeriod`/`updateSsp`/`updateGcm`) — no network call per toggle |
| Legend (`<SuitabilityLegend>` / `<ChangeLegend>`) | Static — computed client-side from the selected mode/accent color | No data dependency |
| Environmental Conditions panel + `<CircleMarker>` | `GET /api/environmental-conditions?lat=&lng=` on map click | See the dedicated dataflow block above — reads the precomputed lookup grid, not a live raster. As of 2026-10-29 this is fully live on at least one machine (`predictors_full.tif` fetched, lookup grid generated and published) — see failure case #1 below for status elsewhere |
| "Reset View" button | Pure client state (`resetSignal`) | Static — no fetch, just re-triggers `FitDistributionBounds`'s effect |

## Failure cases (verified, not hypothetical)

<<<<<<< Updated upstream
1. **`/api/environmental-conditions` returns 500 until the env lookup is generated and
   published.** *(Updated 2026-10-29. This audit originally found the endpoint shelling out
   to `Rscript` per click, which could not work in Docker because the image has no R and
   does not mount `sdm_pipeline/`. The controller was since rewritten to read a precomputed
   grid, so that flow is gone.)* The grid, `outputs/env_lookup/`, is **not** in the
   downloaded `outputs/`; it is generated by `sdm_pipeline/scripts/export_env_lookup.py`
   from `data/env/predictors_full.tif` (fetched by `fetch_models.py --sdm`) and uploaded by
   `sdm:publish`. Until then the response is
   `{"error": "Environmental data is not published yet ..."}`, 500. Steps: root `README.md`
   (SDM setup, step 5) or `sdm_pipeline/README.md`.
2. **The downloaded grid is cached forever.** `storage/app/sdm-env-lookup/` is filled on the
   first click and never refreshed, so re-publishing a changed grid has no effect until
   that folder is deleted. (The old per-click `Rscript` subprocess is gone.)
=======
1. ~~`/api/environmental-conditions` is very likely broken in the Dockerised stack~~
   **Fixed.** Confirmed broken exactly as predicted here (no R in
   `docker/app/Dockerfile`, `sdm_pipeline/` not mounted, none of
   `SDM_PIPELINE_ROOT`/`RSCRIPT_PATH`/`R_LIBS_USER` set anywhere) — the live
   R shell-out has been replaced with the precomputed-lookup flow above
   (`sdm_pipeline/scripts/export_env_lookup.py`,
   `EnvironmentalConditionController`'s rewrite). See
   `sdm_pipeline/README.md`'s "Web-optimized raster export" section and
   that script's own docstring for the full reasoning — same "move the
   raster work out of the live request path" pattern already applied to
   the suitability rasters. **Updated 2026-10-29**: the remaining gap is
   closed — `fetch_models.py --sdm` now also fetches `data/env/predictors_full.tif`
   (added to the manifest, confirmed present on the HF repo as a plain file,
   ~1.82GB), and on this machine the full chain has been run and verified
   end-to-end: `python fetch_models.py --sdm` -> `export_env_lookup.py`
   (1816MB source -> 40MB `predictors_lookup.bin`+`.json`) ->
   `php artisan sdm:publish --force` (confirmed via tinker: both files
   present on the `s3` disk at `sdm/env_lookup/`). Still per-machine/
   per-deployment: anyone else running this needs to run that same chain
   once (or inherit a `herbarium_db`/SeaweedFS that's already had it run) —
   the controller still degrades to a clean 500 ("Environmental data is not
   published yet...") rather than crashing wherever it hasn't been.
2. ~~Per-click R subprocess, no caching~~ **Fixed** — the fseek-based lookup
   above has no per-request process spawn and no live raster read at all;
   the only "cache miss" cost is the one-time download of the two small
   lookup files to local disk.
>>>>>>> Stashed changes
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
   `SpeciesDistributionController::show()` does `abort_unless($model !== null, 404, ...)`.
   Frontend doesn't special-case this response beyond the generic `.finally()` clearing
   `loading` — a 404 just leaves `distribution` as whatever it was previously (stale map)
   rather than clearing it. Worth confirming whether that's the intended UX.

## Shared chrome

Same `<AppSidebar />` as every other page — not re-traced here, see `dashboard.md`.
