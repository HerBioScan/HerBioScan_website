# Page audit: Species Occurrence / Distribution (`/species-distribution`)

Same format as [`dashboard.md`](dashboard.md). Companion to [`DATAFLOW.md`](../DATAFLOW.md)
§3 (covers the sdm_pipeline→DB bridge this page's endpoints read from) and
[`MODULE_ARCHITECTURE.md`](../MODULE_ARCHITECTURE.md).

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
        |-- urls.tif.{continuous,binaryTss,binaryRoc,uncertainty}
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
  --> Process::path($root)->timeout(30)->run([Rscript, 'R/query_env_point.R', lng, lat])
        -- SHELLS OUT to the R pipeline synchronously, per click. Not a DB query, not cached.
        -- $root = env('SDM_PIPELINE_ROOT', '../sdm_pipeline') -- relative to Laravel's base_path
  --> query_env_point.R reads sdm_pipeline's own environmental rasters directly off disk, prints JSON to stdout
  --> JSON {variables: [{code, label, unit, value}]}
  --> setEnvQuery() --> control panel's "Environmental Conditions" list + <CircleMarker> on the map
```

## Failure cases (verified, not hypothetical)

1. **`/api/environmental-conditions` is very likely broken in the Dockerised stack.**
   It shells out to `Rscript`, but neither `docker-compose.yml` nor
   `herbarium_digitisation/docker/app/Dockerfile` installs R, mounts `sdm_pipeline/`,
   or sets `SDM_PIPELINE_ROOT`/`RSCRIPT_PATH` (none of those four strings appear
   anywhere in the Docker setup — checked directly). The default
   `SDM_PIPELINE_ROOT` (`../sdm_pipeline`, relative to the Laravel app) only resolves
   correctly in the **native/local dev layout** where `sdm_pipeline/` sits as a sibling
   directory on disk — inside the `app` container's filesystem, that path doesn't
   exist. Every map click in Docker should return `resolvePipelineRoot() === null` →
   `{"error": "sdm_pipeline is not available on this machine..."}`, 500. This wasn't
   run live to confirm the HTTP response, but the dependency chain is unambiguous from
   the code and the Docker build files — worth verifying directly before relying on this
   feature in the containerised deployment.
2. **Per-click R subprocess, no caching.** Even where it works, every map click spawns
   a fresh `Rscript` process (up to 30s timeout) rather than hitting a cache or
   precomputed grid — repeated clicks near the same point re-run the full script.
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
