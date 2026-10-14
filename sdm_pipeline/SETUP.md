# SDM Setup — Gotchas

Full setup steps are in the root `README.md` / `README_MASTER.md` ("Species
Distribution Models (SDM)" section). This file only records two things those
docs currently get wrong, confirmed directly against the Laravel code in
`herbarium_digitisation/`.

## `SDM_OUTPUTS_DISK=local` does not work

`README.md:305` and `README_MASTER.md` both document
`SDM_OUTPUTS_DISK=local` as the working default, claiming "Laravel's local
disk already serves short-lived signed URLs." It doesn't.

- `config/filesystems.php`'s `local` disk is a plain Flysystem local
  adapter — no `getTemporaryUrl()` method.
- Nothing in the app registers a `Storage::buildTemporaryUrlsUsing()`
  callback (checked the whole `app/` tree). Every other controller that
  calls `temporaryUrl()` hardcodes the `s3` disk specifically — only
  `SpeciesDistributionModel.php:88` uses the configurable `$disk`.
- Result: with the documented default, `Storage::disk('local')->temporaryUrl(...)`
  throws `RuntimeException` the moment `/species-distribution` or a
  specimen detail page tries to render a published model.

**Fix:** set `SDM_OUTPUTS_DISK=s3` in `herbarium_digitisation/.env` (same
SeaweedFS S3-compatible endpoint the rest of the app already uses —
`AWS_ENDPOINT`/`AWS_BUCKET`). `sdm:publish` itself uploads fine to either
disk; the failure is specifically at render time.

## `/species-distribution` loads slowly — candidate fixes

Root cause confirmed directly: the downloaded `Projections/<dotname>.Current.tif`
files are genuinely large (22–41MB each, full CHELSA-native resolution,
~44.7M cells per `config.R`'s `STUDY_EXTENT`). `SuitabilityMapLayer.tsx`
fetches the whole file and decodes it client-side with pure-JS `georaster`
before anything renders — a comment in that file already calls this out
("~40 MB GeoTIFFs"). This is a known, deliberate trade-off, not a bug: the
team previously compared PNG-overlay / client-GeoTIFF / tile-pyramid
rendering and picked client-GeoTIFF (PNG misaligned with the basemap via
`ImageOverlay`'s lack of reprojection; tiles were slower due to per-tile
Laravel proxy overhead). None of the options below were implemented yet —
this is a list to choose from, not a changelog.

| Option | What it changes | Effect | Cost / risk |
|---|---|---|---|
| **Downsample + compress rasters before publish** | Add a post-processing step (GDAL/rasterio, Python — no R needed) that resamples each `.tif` to a web-display resolution (e.g. a few hundred–low thousands of pixels per side — `GeoRasterLayer` already caps render resolution at 256) and applies DEFLATE/LZW compression, run once per species before `sdm:publish` uploads it | Biggest lever: likely cuts 40MB → low single-digit MB per file with no visible quality loss, since the map can't show more detail than that anyway | Needs a new script + a venv with rasterio (not currently installed anywhere in the repo); must decide where in the pipeline this runs (a new pipeline stage vs. a `sdm:publish`-time hook) and keep the full-resolution `.tif` as the analytical source of truth, only shrinking the web-published copy |
| **Stop re-signing the URL on every request** | `SpeciesDistributionController::show()` calls `temporaryUrl()` fresh each request, so the query string (signature + expiry) changes every time — even revisiting the same species re-downloads the full raster instead of hitting the browser's HTTP cache | Fixes *repeat* visits to the same species in the same browsing session; does nothing for the first load of any given species | Small, low-risk change (e.g. cache the signed URL server-side for slightly less than its validity window); doesn't address the fundamental file-size problem |
| **Convert to Cloud-Optimized GeoTIFF (COG) + range-request partial reads** | Re-encode rasters with internal tiling/overviews, and have the frontend fetch only the pixels needed for the current viewport/zoom (via `geotiff.js`'s windowed reads) instead of the whole file | Closest to "only pay for what you can see" — could make even the full-resolution raster fast | Biggest engineering lift of the three: real frontend rework in `SuitabilityMapLayer.tsx`/`loadGeoRaster()`, and needs verifying it doesn't reintroduce the "tile-pyramid" problems noted above — signed URLs do point directly at SeaweedFS (not proxied through Laravel), so the specific proxy-overhead objection may not apply here, but that needs confirming, not assuming |
| **Prefetch / warm the cache on page load** | Kick off the raster fetch earlier (e.g. as soon as a species is selected in the dropdown, before the user finishes interacting) | Hides latency rather than reducing it; perceived speed only | Minimal code change, but masks the problem rather than fixing it — combine with one of the above, not instead of |

No action taken yet — pick one (or more) and we implement it as a separate
step.

## Only the Continuous layer is actually published

The docs describe switching between Continuous / Binary TSS / Binary ROC /
Uncertainty layers. In the current code
(`PublishSdmOutputs.php`'s `RASTER_LAYERS = ['continuous' => 'Current']`),
only the Continuous `.tif` is ever uploaded or recorded. The
`binary_tss_tif_path` / `binary_roc_tif_path` / `uncertainty_tif_path`
columns exist on `species_distribution_models` but are never populated —
those layer buttons have no backing data yet.
