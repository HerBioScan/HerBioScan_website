# Species Distribution Modelling (SDM)

Stub — split out of the old single-file `MODULE_ARCHITECTURE.md`, not yet rewritten to
the [`DIGITISATION_PIPELINE.md`](DIGITISATION_PIPELINE.md) template (Overview → How
it's built → Data ingested → Routes offered → Key files). See [`README.md`](README.md).
Chronological trace of this flow: [`../DATAFLOW.md`](../DATAFLOW.md) §3.

## `herbarium_digitisation` bridge

| File | Responsibility |
| --- | --- |
| `app/Console/Commands/PublishSdmOutputs.php` | Reads `sdm_pipeline/outputs/`, uploads rasters, writes `species_distribution_models`/`species_future_projections` |
| `app/Models/SpeciesDistributionModel.php`, `SpeciesFutureProjection.php` | DB models for published SDM results |
| `app/Http/Controllers/SpeciesDistributionController.php` | `index`/`show` JSON endpoints the frontend reads |
| `resources/js/components/SuitabilityMapLayer.tsx` | Renders the continuous suitability raster as a Leaflet overlay |
| `resources/js/components/SuitabilityCompareLayers.tsx` | Side-by-side/diff view — needs raw (not byte-packed) pixel values |
| `resources/js/pages/user/speciesdistribution.tsx`, `map.tsx` | Pages that fetch and display the above |

`EnvironmentalConditionController.php` ("click the map" lookup) is also part of this
bridge — see [`../pages/species-distribution.md`](../pages/species-distribution.md) and
[`../DATAFLOW.md`](../DATAFLOW.md) §3 step 6 for its full, code-verified dataflow
(precompute-then-lookup pattern, replacing a live `Rscript` shell-out that doesn't work
in the Dockerised deployment).

## `sdm_pipeline` (R, orchestrated; Python only for web-export)

`run_pipeline.R` is itself the authoritative, deterministic execution graph — no static
analysis needed, just read the `steps` list.

| Stage | Responsibility |
| --- | --- |
| `R/00_setup_check.R` | Environment/package sanity check |
| `R/01_extract_occurrences.R` | Pull occurrence records |
| `R/02_qc_coordinates.R` | Coordinate QC |
| `R/03_fetch_environmental_data.R` / `03b_thin_coordinates.R` | Current-climate fetch + spatial thinning |
| `R/04_fetch_future_environmental_data.R` | Future-climate fetch (unconditional, runs alongside 03) |
| `R/05_generate_background.R` | Background/pseudo-absence points — masks study extent *before* selection |
| `R/06_variable_selection.R` | Per-species variable selection on the masked stack |
| `R/07_train_ensemble_sdm.R` | Trains the ensemble SDM per species |
| `R/08_project_current.R` | Projects current suitability; per-species completeness check |
| `R/09_project_future_scenarios.R` | Projects future scenarios (runs once 08 + fetched future data exist) |
| `R/10_export_web_assets.R` | Writes `web/*.json` (species, bounds, metrics, occurrence_points, future_scenarios) |
| `R/11_generate_color_previews.R` | Preview images |
| `R/12_cleanup_biomod_folders.R` | Cleanup |
| `R/utils.R`, `R/parallel_utils.R`, `config.R` | Shared helpers/config, sourced once at the top of `run_pipeline.R` |
| `scripts/export_web_rasters.py` (`.venv`, `requirements.txt`) | Post-processing only, reads stage 10's `Projections/*.tif`, never touches R's own outputs — see [`../DATAFLOW.md`](../DATAFLOW.md) §3 |
| `scripts/export_env_lookup.py` (same `.venv`/`requirements.txt`) | Post-processing only, reads `data/env/predictors_full.tif` (an early-pipeline intermediate, not `outputs/`), writes `outputs/env_lookup/predictors_lookup.{bin,json}` for `EnvironmentalConditionController` — see [`../DATAFLOW.md`](../DATAFLOW.md) §3 step 6 |
