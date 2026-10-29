# SDM Setup — Gotchas

Full setup steps are in the root `README.md` / `README_MASTER.md` ("Species
Distribution Models (SDM)" section). This file records gotchas confirmed
directly against the Laravel code in `herbarium_digitisation/`.

## `SDM_OUTPUTS_DISK=local` — an earlier version of this note said it fails; it does not

An earlier version of this section claimed the `local` disk has no
`getTemporaryUrl()` and that `/species-distribution` would throw
`RuntimeException` with `SDM_OUTPUTS_DISK=local`. That was wrong for this app
(Laravel 12.70, `config/filesystems.php`'s `local` disk has `'serve' => true`).
Checked 2026-10-29 inside the running `app` container:

```
Storage::disk('local')->temporaryUrl('sdm/x/y.tif', now()->addMinutes(15))
// -> http://localhost:8000/storage/sdm/x/y.tif?expires=...&signature=...
```

**Not checked:** loading a published raster through that `/storage/...` URL in
a browser. `SDM_OUTPUTS_DISK=s3` is the configuration that has been exercised
end to end in the Docker stack (`sdm:publish` → 9 species, 405 future
projections, 414 `.tif` objects in SeaweedFS), so use it if `local` misbehaves.

Where the copy lands (publish **copies** ~13.7 GB, it does not move):

- `local` → `herbarium_digitisation/storage/app/private/sdm/` on the host disk.
- `s3` → the SeaweedFS bucket (`AWS_ENDPOINT`/`AWS_BUCKET`); in Docker that is
  the `seaweed-data` volume inside Docker's virtual disk
  (`docker_data.vhdx`), which grows but never shrinks on its own.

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
