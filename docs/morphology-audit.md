# HerBioScan morphology audit

Read-only investigation. No migrations or seeders were run and the database was not queried. Counts below come from seed files and code, not live rows.

## Summary

- **Seeded measurements: teammate is partly right.** `PlantMeasurementSeeder` and `DemoLeafMeasurementSeeder` generate synthetic values with `fake()`. But `RealDigitisationJobSeeder` also replays 30 real Herbascan jobs (Dipterocarpus): 148 `plant_measurements` rows and 213 segmented components from real pipeline output (`database/data/real_jobs/jobs.json`). The paper shouldn't say "all synthetic" or "all real".
- **Geographical filter: partly right.** No morphology view has a region, country or map-area filter. But `/map` filters by species name and year range, and `/stats` filters by country and species. Neither feeds a morphology view.
- **Side-by-side comparison: right, with one exception.** No specimen, leaf or species comparison exists. The only "Compare" is an original vs colour-corrected image modal in `digitisation1.tsx`.
- **Segmented outlines exist in one place only.** SVG overlays on the sheet in `segmentation-review.tsx`; no cutout rendering, no multi-specimen view.
- **No serration, apex-shape, petiole-length or venation measurements.** Only species-level categorical traits from `ground_truth.json` (leaf apex, margin, base, venation entries), not per specimen and not measured.

## Findings

### Q1. Morphology UI

| Page | Route | Shows | Controls |
|---|---|---|---|
| `user/species.tsx` | `/species` (`web.php:83`) | Species cards with averages by organ (`whole_leaf`/`blade`/`petiole`, `species.tsx:43-48`); second tab lists specimens | Name search, "mine only", attribute-trait drawer, min/max sliders on `avg_perimeter`/`avg_area`/`avg_aspect_ratio` per organ (`SpeciesController.php:83-127, 171-227`) |
| `user/species-detail.tsx` | `/species/{plantId}` (`web.php:84`) | "avg leaf …" cards (`whole_leaf` only, lines 417-438); "Species averages" per component type (498-503); per-sheet measurement rows (586) | None |
| `user/segmentation-review.tsx` | `/digitisation/jobs/{id}/segmentation` (`web.php:90`) | Per-component outlines, boxes, cm values, scale | Layers outlines/boxes/both/none (line 229), accept, delete, redraw, scale, box correction |
| `user/digitisation1.tsx`, `job.tsx` | `/digitisation1`, `/job` | Job outputs: per-row measurements (`DigitisationController::outputs`, ~835-860) | Per-job selection |

`plantdetail.tsx` (`/plantdetail`) shows the sheet, edit history and distribution model, not measurements.

The species-level pages read three fixed keys: `whole_leaf`, `blade`, `petiole`. The real pipeline classes differ (see Q5).

### Q2. Geographical filtering

- **Map:** `GET /herbarium-sheets` (`web.php:218`, `MapController.php:14-62`) returns up to 2000 sheets with coordinates, no `ORDER BY`. `map.tsx:1032-1043` filters client-side by name substring and year range only. Markers cluster by pixel distance (`map.tsx:694-745`).
- **Stats:** `StatsController.php:14-22, 178` filters by `country`, `species` and has-coordinates; `stats.tsx` has a country selector.
- **Species/specimen lists:** `SpeciesController` has no country, locality or coordinate filter; they are displayed on specimen cards only.
- **Combining:** country + species exists only on `/stats`, and nothing passes it to a morphology view. `HerbariumSheets` has `region`, `elevation`, `coordinates` in `$fillable` (`HerbariumSheets.php:18`), but I found no query using them.

### Q3. Comparison views

None for specimens, leaves or species. The only compare feature is `ComparePaneView` and its modal (`digitisation1.tsx:2108-2186, 3039, 4040`): original vs colour-corrected image of one sheet. No UI or API takes multiple specimens or species.

### Q4. Segmented leaf display

- **Outline overlays:** yes, in `segmentation-review.tsx`. Polygons are in the analysed image's pixel frame and drawn as SVG over the image (lines 46-47, 1037-1041). All components of one sheet draw together; layer toggle at line 229.
- **Image endpoint:** `/api/segmentation-review/{job}/images/{id}/image` (`web.php:96`).
- **Cutouts:** none. No code crops a sheet to a polygon or mask.
- **Several sheets at once:** no, one sheet at a time.

### Q5. Traits stored and displayed

**`plant_measurements`** (migration `2026_03_10_041747`, lines 14-29; model lines 13-37): `component_name`, `component_type`, `perimeter`, `area`, `bbox_min_long_side`, `bbox_min_short_side`, `units`, `conversion_factor`, `aspect_ratio` (string). No pixel columns; values appear to be cm / cm² (a real component has `area_cm2` 72.88 vs measurement `area` 73.07). `units` is a double with unclear meaning.

**`extract_job_components`** (migration `2026_10_16`, lines 21-51): polygon and bbox, detector and segmentation scores; pixels `area_px`, `perimeter_px`, `long_px`, `short_px`; cm `area_cm2`, `perimeter_cm`, `long_cm`, `short_cm`; `aspect_ratio`, `rotate_angle`. Both px and cm are stored here, on the segmentation-review side only.

**Real component classes** in `jobs.json`: `leaf_partial` 84, `leaf_whole` 64, `seed_fruit_one` 51, `bud` 8, `specimen` 4, `flower_many` 2. No petiole or blade class. `HERBASCAN.md:214-223` says measurements are leaf-only (`leaf_whole`/`leaf_partial`).

**Serration, apex shape, petiole length, venation:** nothing measured or stored per specimen. `SpeciesAttributeImportService.php:16-20` and `ground_truth.json` hold species-level categorical traits: leaf apex (acuminate, acute, cuspidate…), leaf margin (revolute, sinuate, straight, undulate; no "serrate" seen), lateral veins, intercostal venation, midrib, petiole. They are filterable in `species.tsx` with a glossary (~196-260). They are literature-style multi-hot labels, not pipeline output.

### Q6. Species-level aggregation

`PlantMeasurementAggregationService`:
- `averagesByPlantIds` (line 17) and `averagesBySheetIds` (line 35) call `averageByComponentType` (158-168): **count and mean only** for perimeter, area, aspect ratio. No SD, min or max per species.
- `globalBoundsByComponentType` (line 80): min/max of per-species means, used for slider ranges.
- `samplesBySheetIds` (line 53) does `keyBy('component_type')` (line 62), so only one leaf per type per sheet survives (last wins).
- No region split; grouping is by `plant_id`, `sheet_id` and `component_type` only.
- Deleted components are excluded via `PlantMeasurement::withoutDeletedComponents` (model line 47). Pending rows are included.

### Q7. Seeded data

`DatabaseSeeder.php:17-33` order: `HerbariumSheetsSeeder`, `ExtractJobSeeder`, `PlantMeasurementSeeder`, `DemoLeafMeasurementSeeder`, `RealDigitisationJobSeeder`.

- **Specimen records** (`HerbariumSheetsSeeder.php:16-57`): up to `TARGET = 500` sheets from `mock_data/herbarium_sheets.json` (the `SelectsQualityRecords` docblock calls them GBIF-sourced). The JSON has 6,365 rows, 6,362 with coordinates: Malaysia 2,824, Indonesia 1,252, Philippines 584, Thailand 500. 64 Dipterocarpus species. Region and coordinates are plausibly real GBIF data; provenance not confirmed.
- **`PlantMeasurementSeeder`** (`:16-76`): 5 hard-coded rows across the first 2 completed jobs (`whole_leaf`/`blade`/`petiole`, `conversion_factor` 2.0).
- **`DemoLeafMeasurementSeeder`** (`:42-57, 106-158, 163-211`) is synthetic:
  ```php
  'long' => fake()->randomFloat(1, 4, 14),
  'short' => fake()->randomFloat(1, 1.5, 6),
  ...
  if (fake()->boolean(50)) { // adds blade + petiole rows
  ```
  One fake completed job per sheet that has an image and plant; 1 `whole_leaf` row, plus blade and petiole half the time. Area is `long*short*fillFactor` with `fillFactor = fake()->randomFloat(2, 0.55, 0.75)`. One random profile per species, so within-species variation is ±15% noise. Not usable as morphological evidence. Row count depends on how many sheets have a bucket image.
- **`RealDigitisationJobSeeder`** (`:27-102`): replays 30 jobs from `jobs.json` (commit `f0b3dfc`): 148 measurements, 213 components. 19 of 30 sheets carry a species: *D. alatus* 6, *borneensis* 3, *acutangulus* 2, *geniculatus* 2, and one each of *caudiferus*, *applanatus*, *zeylanicus*, *baudii*, *condorensis*, *retusus*. Only 5 sheets have latitude; country is mostly empty or from label text (Malaysia, Thailand, Indonesia, Singapore, Palau, Ceylon).

**Likely bug:** all 148 real measurements have `component_type = null`, while the species UI keys on `whole_leaf`/`blade`/`petiole`. From the code, real rows probably don't appear in species stat cards or range filters; `species-detail.tsx:498-503` iterates `Object.keys(measurementAverages)`, so null-typed rows may show as an empty-named group. Inferred, not run. Confirm before screenshotting.

### Q8. Real measurements reaching the database

A path exists:
1. `HerbascanService` submits stored images (port 9000).
2. Herbascan calls back at the `herbascan.callback.status` route.
3. `ResultProcessingService::saveMeasurementsFromJson` (`:72-96`) writes `plant_measurements`.
4. `ComponentIngestService` (queued) loads `Data/Components/*.json` into `extract_job_components`.
5. `ResultProcessingService.php:104-115` skips re-import once the job has review edits.

The real seeds look like captured output of this flow (components reviewed `2026-11-23`, `callback_payload` present). I couldn't test it live, and Herbascan is a separate repo. `CLAUDE.md` notes the Herbascan callback token isn't wired in that repo yet. Real non-synthetic data exists in seeds, but "working end-to-end" is unconfirmed.

### Q9. Review status

- **Per component** (`extract_job_components`, migration lines 43-47): `source` (`model` | `human`), `status` (`pending` | `confirmed` | `edited` | `deleted`), `reviewed_by`, `reviewed_at`.
- **Per sheet** (`extract_job_images`): `review_status`, `reviewed_by`, `reviewed_at`.
- **`plant_measurements`:** none of these columns; status is joined by `leaf_name` = `component_name`.
- **Exposed in** `outputs()` (`DigitisationController.php:~849-860`) and the CSV export (`/api/digitisation/jobs/{id}/measurements.csv`).
- **Verified-only filter:** none. No species view or aggregation restricts to `confirmed`. All 213 seeded components are `confirmed` with `source = model`; none were human-edited.

## Panel feasibility

| Panel | Possible today? | What's missing | Files to change |
|---|---|---|---|
| A: map, one species in 2+ regions | **Yes, as is.** Search a species in `/map`; clusters show geography. | No explicit country/region filter or legend. 2000-marker cap with no ORDER BY. Region/coordinates are mock data. | Optional: `map.tsx` (country control near line 968), `MapController.php:14-62` (`country` param, `orderBy`) |
| B: same-species specimens or leaf cutouts by region | **Partial.** `/species/{id}` shows sheet thumbnails with locality, country, per-sheet measurements. | No region grouping or filter. No cutouts. Real data has one two-country same-species set (*D. borneensis*: Malaysia and Indonesia) with polygons. | `SpeciesController::show`, `species-detail.tsx` (country filter). New cutout endpoint using `extract_job_components.polygon` plus a grid component. |
| C: two-species comparison cards | **No, needs a new feature.** | No compare route, UI or API. Trait data exists (`species_attributes`, aggregates) but is never shown for two species together. | New `SpeciesCompareController`, a `web.php` route, new `user/species-compare.tsx`; reuse `PlantMeasurementAggregationService::averagesByPlantIds` and the attribute map. |

**Panel B cutout outline:** add an endpoint that loads a component's polygon and crops the image server-side, or clip an `<image>` with an SVG `clipPath` using the `polygonPoints` approach in `segmentation-review.tsx:1037`. Render a grid for one species filtered by country.

**Panel C outline:** select two species, call the aggregation service for each, add SD and min/max to `averageByComponentType` if ranges are wanted, and render two cards with the trait categories (apex, margin, base, venation) side by side.

## Open questions

- **Live row counts:** the database was not queried, so the number of synthetic measurement rows, and whether real jobs are seeded in the current DB, are unknown.
- **Real data hidden by `null` types:** not confirmed that null `component_type` hides real rows from `species.tsx` and the species stat cards. Check first.
- **`units` / `conversion_factor`:** `PlantMeasurement.units` is a double and nothing says which unit it holds.
- **Herbascan behaviour:** serration, apex, venation and petiole handling not verified (separate repo).
- **Mock sheet provenance:** the GBIF origin comes from a trait docblock and data shape, not a source file or README.
- **Species-detail traits:** not checked whether `species-detail.tsx` shows attribute traits; only `species.tsx` was confirmed to filter by them.
