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

## `/species-distribution` loads slowly — fix shipped (downsample + compress)

Root cause confirmed directly: the downloaded `Projections/<dotname>.Current.tif`
files are genuinely large (22–41MB each, full CHELSA-native resolution,
~44.7M cells per `config.R`'s `STUDY_EXTENT`). `SuitabilityMapLayer.tsx`
fetches the whole file and decodes it client-side with pure-JS `georaster`
before anything renders — a comment in that file already calls this out
("~40 MB GeoTIFFs"). This was a known, deliberate trade-off, not a bug: the
team previously compared PNG-overlay / client-GeoTIFF / tile-pyramid
rendering and picked client-GeoTIFF (PNG misaligned with the basemap via
`ImageOverlay`'s lack of reprojection; tiles were slower due to per-tile
Laravel proxy overhead).

**Shipped:** the "downsample + compress" option below, via a new
standalone Python script (`scripts/export_web_rasters.py`) that runs after
this R pipeline, not as part of it — see
[`README.md`'s "Web-optimized raster export"](README.md#web-optimized-raster-export-run-after-this-pipeline-not-part-of-it)
for how to run it, and
[`RASTER_WEB_OPTIMIZATION_REPORT.md`](RASTER_WEB_OPTIMIZATION_REPORT.md)
for the full options analysis this was chosen from. `PublishSdmOutputs.php`
now prefers its output (`web/<dotname>.<suffix>.web.tif`) and falls back to
the raw `Projections/*.tif` for any species the script hasn't been run on.

The other three options below were considered and **not** implemented —
still worth doing later, just smaller or riskier wins than this one:

| Option | What it changes | Effect | Cost / risk |
|---|---|---|---|
| **Stop re-signing the URL on every request** | `SpeciesDistributionController::show()` calls `temporaryUrl()` fresh each request, so the query string (signature + expiry) changes every time — even revisiting the same species re-downloads the full raster instead of hitting the browser's HTTP cache | Fixes *repeat* visits to the same species in the same browsing session; does nothing for the first load of any given species | Small, low-risk change (e.g. cache the signed URL server-side for slightly less than its validity window); doesn't address the fundamental file-size problem |
| **Convert to Cloud-Optimized GeoTIFF (COG) + range-request partial reads** | Re-encode rasters with internal tiling/overviews, and have the frontend fetch only the pixels needed for the current viewport/zoom (via `geotiff.js`'s windowed reads) instead of the whole file | Closest to "only pay for what you can see" — could make even the full-resolution raster fast | Biggest engineering lift of the three: real frontend rework in `SuitabilityMapLayer.tsx`/`loadGeoRaster()`, and needs verifying it doesn't reintroduce the "tile-pyramid" problems noted above — signed URLs do point directly at SeaweedFS (not proxied through Laravel), so the specific proxy-overhead objection may not apply here, but that needs confirming, not assuming |
| **Prefetch / warm the cache on page load** | Kick off the raster fetch earlier (e.g. as soon as a species is selected in the dropdown, before the user finishes interacting) | Hides latency rather than reducing it; perceived speed only | Minimal code change, but masks the problem rather than fixing it — combine with one of the above, not instead of |

## Only the Continuous layer is actually published

The docs describe switching between Continuous / Binary TSS / Binary ROC /
Uncertainty layers. In the current code
(`PublishSdmOutputs.php`'s `RASTER_LAYERS = ['continuous' => 'Current']`),
only the Continuous `.tif` is ever uploaded or recorded. The
`binary_tss_tif_path` / `binary_roc_tif_path` / `uncertainty_tif_path`
columns exist on `species_distribution_models` but are never populated —
those layer buttons have no backing data yet.
