# Species Distribution raster loading — optimization report

**Status: Option 1 (downsample + recompress) implemented** — see
`scripts/export_web_rasters.py` and `README.md`'s "Web-optimized raster
export" section for how to run it. This report's analysis and the options
considered are left as-is below for reference; options 2-4 remain
unimplemented.

Originally prepared for teammate review, expanding on the candidate-fix
table in
[`SETUP.md`](SETUP.md#species-distribution-loads-slowly--fix-shipped-downsample--compress)
with directly-measured numbers and a recommendation on scope. The analysis
below reflects that original pre-implementation state; see the status note
above for what actually shipped.

## The problem

`/species-distribution` (and the distribution inset on `plantdetail.tsx`)
takes roughly 20 seconds to render a species' suitability raster.

## Confirmed root cause

`SpeciesDistributionController::show()` signs a URL straight to the R
pipeline's analytical output —
`sdm_pipeline/outputs/<slug>/Projections/<dotname>.Current.tif`, written by
[`08_project_current.R:200`](R/08_project_current.R#L200) with no resizing
or recompression. `PublishSdmOutputs.php` uploads that file byte-for-byte;
nothing in the publish step shrinks it. The same is true for every future
scenario raster (`09_project_future_scenarios.R`'s output), published the
same way.

`resources/js/components/SuitabilityMapLayer.tsx` fetches that file whole
and decodes it client-side with the pure-JS `georaster` library before
anything can render — the file already has a comment acknowledging this
("~40 MB GeoTIFFs").

**Directly measured** (all 9 species currently in `outputs/`):

| Species | `Current.tif` size |
|---|---|
| Dipterocarpus_caudifer | 22.9 MB |
| Dipterocarpus_kunstleri | 25.9 MB |
| Dipterocarpus_crinitus | 26.0 MB |
| Dipterocarpus_hasseltii | 33.2 MB |
| Dipterocarpus_gracilis | 34.7 MB |
| Dipterocarpus_obtusifolius | 36.1 MB |
| Dipterocarpus_grandiflorus | 37.7 MB |
| Dipterocarpus_alatus | 38.9 MB |
| Dipterocarpus_oblongifolius | 41.9 MB |

Parsed the TIFF header of `Dipterocarpus_alatus` directly (not just file
size):

| Property | Value |
|---|---|
| Dimensions | 8737 × 4909 px (~42.9M cells) |
| Bits per sample | 32 (IEEE float, `SampleFormat=3`) |
| Bands | 1 |
| Compression | LZW (already compressed — this is the *post*-compression size) |
| Tiled (COG-style) | No — strip-organized, no internal overviews |

Decoded in the browser, that's a **~171 MB `Float32Array`** per raster load
(42.9M cells × 4 bytes), every single page visit — `georaster-layer-for-leaflet`
then resamples that whole array into map tiles on top. That decode-and-resample
cost, on top of the 20-40MB network transfer, is the 20 seconds.

**Why it's this large:** the grid is the model's native prediction
resolution (CHELSA-native, `config.R`'s `STUDY_EXTENT`) — far finer than
anything a Leaflet viewport can show on screen. `GeoRasterLayer` itself caps
render resolution at 256px per tile, so nearly all of that precision is
discarded at render time anyway.

## Can this be fixed without touching `sdm_pipeline/R/*.R`?

**Yes.** The actual byte-size reduction requires a raster-processing tool
capable of resampling + recasting + recompressing a GeoTIFF correctly
(dimensions, CRS, nodata, georeferencing all have to stay consistent) — but
that tool does not have to be R. A **separate post-processing step, run
after the existing R pipeline finishes**, reading the already-written
`Projections/*.tif` files as plain input and writing new, smaller copies,
never needs to open any file under `sdm_pipeline/R/`.

The constraint to flag for the team: **GDAL/rasterio is not installed
anywhere in this repo today.** R's `terra` package bundles its own GDAL, but
that's only reachable from R. A repo-wide search turned up no Python
geospatial dependency in `ai_service_identification/` or
`digitisation_pipeline/` either. So "don't touch the R export" is achievable,
but it means onboarding a new dependency (Python + `rasterio`, or a GDAL CLI
install) and a new script/service — not a one-line change.

## Options (none modify `sdm_pipeline/R/*.R`)

### 1. Downsample + recompress before publish — the big lever

New standalone script (e.g. `sdm_pipeline/scripts/export_web_rasters.py`,
or it could live inside `herbarium_digitisation/` as a step `sdm:publish`
shells out to) using `rasterio`/GDAL:

- Resample each `.tif` down (e.g. `gdal_translate -outsize` or
  `rasterio`'s decimated read) to a few hundred–low thousands of pixels per
  side — comfortably above what `GeoRasterLayer`'s 256px tiles can even
  display.
- Rescale the 0–1 suitability values into a scaled 8-bit byte raster with an
  explicit nodata value (4× smaller per-cell before compression even runs).
- Write with `COMPRESS=DEFLATE`, `PREDICTOR=2`.
- Output to a new `web/` copy per raster; **leave the original analytical
  `.tif` untouched** as the source of truth for science/stats.

Then point `PublishSdmOutputs.php` at the new `web/*.tif` path instead of
`Projections/*.tif` for both the current-climate layer and every future
scenario, and adjust `SuitabilityMapLayer.tsx`'s `pixelValuesToColorFn` to
rescale the byte value back to 0–1.

**Expected effect:** combining the resolution cut and the bit-depth cut
plausibly takes a 20-42MB file to well under 1MB, with no visible quality
loss (the map can't render more detail than this today regardless).

**Cost:** new Python dependency + script, a decision on where it runs
(one-off backfill vs. a pipeline-adjacent stage vs. a `sdm:publish`-time
hook), and re-publishing (re-uploading to S3, overwriting
`species_distribution_models` rows) for species already live.

### 2. Stop re-signing the raster URL on every request

`SpeciesDistributionModel::toDistributionPayload()` calls
`Storage::disk($disk)->temporaryUrl(...)` fresh on every request, so the
signature/expiry query string changes every time — even reloading the exact
same species re-downloads the full raster instead of hitting the browser's
HTTP cache. `SpeciesController::signedUrl()` already solves this same
problem for thumbnails with a short `Cache::remember` (see
[`SpeciesController.php:352-361`](../herbarium_digitisation/app/Http/Controllers/SpeciesController.php#L352-L361));
the same pattern isn't applied here.

**Effect:** fixes *repeat* visits to the same species within the cache
window (back-navigation, refresh, multiple users hitting a popular species).
Does nothing for the first load of any given species — doesn't address the
core problem.

**Cost:** trivial, low-risk, Laravel-only change.

### 3. Cloud-Optimized GeoTIFF (COG) + range-request partial reads

Re-encode with internal tiling + overviews (still a GDAL-family tool, still
not R), and have the frontend fetch only the pixels needed for the current
viewport/zoom via `geotiff.js`'s windowed reads, instead of the whole file.

**Effect:** closest to "only pay for what you can see" — could make even a
full-resolution raster fast, and composes with option 1 rather than
replacing it.

**Cost:** biggest engineering lift — real rework of
`SuitabilityMapLayer.tsx`/`loadGeoRaster()`. Worth noting: the signed URLs
here point directly at SeaweedFS, not proxied through Laravel, so the
per-tile-proxy-overhead objection that ruled out the earlier tile-pyramid
attempt may not apply to range-reads against SeaweedFS directly — but that
needs confirming, not assuming.

### 4. Decode off the main thread

Move the `parseGeoraster()` call in `loadGeoRaster()`
([`SuitabilityMapLayer.tsx:125-147`](../herbarium_digitisation/resources/js/components/SuitabilityMapLayer.tsx#L125-L147))
into a Web Worker.

**Effect:** doesn't reduce total wall-clock time or bytes transferred, but
stops the decode from freezing the UI thread while it happens — makes the
wait feel less broken, not shorter.

**Cost:** small, frontend-only.

## Recommendation for the team to weigh in on

Option 1 is the only one that fixes the actual problem; 2 and 4 are small,
safe, worth doing regardless of what's decided on 1; 3 is a bigger bet that
should wait until 1 is in and the team sees whether it's enough.

Open questions for the teammate reviewing this:
- Where does the new Python/rasterio step live, and in what environment
  (new venv? a container alongside the existing R pipeline container?)
- Does it run once as a backfill over the 9 already-published species plus
  all 45 future-scenario rasters, going forward as a standard step, or both?
- Is losing float precision (scaled byte) acceptable for every consumer of
  these rasters, or only the web-facing copy (the analytical `.tif` stays
  float32 either way under this plan)?
