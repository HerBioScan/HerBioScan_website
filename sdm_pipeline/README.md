# Dipterocarpus SDM Pipeline (Proof of Concept)

A standalone R pipeline that trains ensemble species distribution models
(SDMs) for a small set of *Dipterocarpus* species, using this project's own
GBIF occurrence data (`create_mock_data/0068426-260226173443078/occurrence.txt`)
and newly-sourced environmental layers for Southeast Asia.

This grew out of reading the geoSABINA paper (a Spanish plant-ecology
database built on an ensemble SDM methodology). geoSABINA's own data
(Spanish species, Spanish climate/soil layers) can't be reused directly —
no species or geographic overlap with Dipterocarpus. What this pipeline
replicates is the **method**: an ensemble of GLM + gradient-boosted trees +
random forest, weighted by AUC, applied to this project's own data.

**This is a data-science deliverable, not a platform feature.** It produces
suitability rasters and evaluation metrics as file outputs. The pipeline
itself is not wired into the Laravel app or any microservice — stage 09
(below) only exports web-consumable metadata (bounds/species/metrics JSON)
into each species' `outputs/<slug>/web/` folder; the website renders the
analytical `.tif` rasters directly (client-side GeoTIFF) rather than a
separately-generated image, so no colorized asset needs to be exported here.
A separate Laravel `sdm:publish` command (in `herbarium_digitisation/`) reads
that metadata plus the `.tif` files and uploads them to S3/the database.
This pipeline never talks to Laravel or S3 directly.

## Prerequisites

- **R and RTools are required and are not part of this repo's usual stack**
  (the rest of the project is Laravel/PHP + Python microservices). Install:
  - R: `winget install --id RProject.R`
  - RTools (Windows, needed to compile `sf`/`terra`'s GDAL/GEOS/PROJ
    bindings from source): `winget install --id RProject.Rtools`
- Internet access, to download CHELSA/WorldClim climate rasters and
  rnaturalearth country boundaries on first run, and to install `covsel`
  from GitHub (`install_packages.R` handles this via `remotes`).

## How to run

```
cd sdm_pipeline
Rscript install_packages.R      # or: R -e "renv::restore()" if renv.lock is present
Rscript run_pipeline.R
```

Each stage can also be run independently (`Rscript R/01_extract_occurrences.R`,
etc.) once `config.R` and `R/utils.R` have been sourced — useful for
re-running a single stage without redoing an expensive raster download or
model fit.

## Species (proof-of-concept set)

`Dipterocarpus gracilis`, `D. kunstleri`, `D. oblongifolius`, `D. grandiflorus`,
`D. caudiferus` — chosen for having the most **real** (non-fallback) GBIF
coordinates (~140-215 points each) after tier-1 extraction (see "Coordinate
QC" below). `D. crinitus` (~132 pts) is the fallback 6th choice if any of
the 5 drops below `MIN_POINTS_PER_SPECIES` (50) after QC.

## Coordinate extraction and QC

`create_mock_data/convert_preserved_dwc.py` fills missing coordinates with a
4-tier fallback (admin-region centroid -> geocoded locality -> country
centroid) for the app's own map display. Those fallback coordinates are
**not used here** — using them would fake spatial precision and corrupt
the model (e.g. plotting a specimen at Indonesia's country centroid
regardless of where in the archipelago it was actually collected).

`R/01_extract_occurrences.R` reads `occurrence.txt` directly and keeps only
rows with a real, non-empty `decimalLatitude`/`decimalLongitude` — bypassing
the fallback entirely.

`R/02_qc_coordinates.R` then applies:
1. A bounding-box filter on the SE-Asia study extent (`config.R`) — this
   alone catches a confirmed outlier: a *D. oblongifolius* record with
   `decimalLongitude = 11.8` (a Sabah/Ranau locality that should sit around
   116.8 — almost certainly a truncated digit).
2. `CoordinateCleaner::clean_coordinates()` — catches error classes a
   bounding box can't (country/capital centroids, GBIF-office coordinates,
   zero/equal coordinates, exact duplicates), relevant since the same GBIF
   extraction is known to leak centroid-derived coordinates elsewhere.

All exclusions are logged with a reason to `data/occurrence_qc/qc_flags.csv`
(never silently dropped). The known `lon=11.8` record appearing in that log
is the concrete regression check that QC is actually running.

## Environmental data

Primary source: **CHELSA v2.1** bioclim (19 variables), read via `/vsicurl/`
windowed GDAL reads so only the SE-Asia tile window is downloaded, not the
full global rasters.

**Fallback (explicit, logged to `data/env/source_used.txt`, never silent):**
WorldClim 2.1 via `geodata::worldclim_global()`, used only if CHELSA's
remote reads fail (no `/vsicurl/` curl driver, unreliable network). Check
`source_used.txt` after a run to see which source was actually used.

Optional/stretch: SoilGrids edaphic variables (pH, nitrogen, sand, organic
carbon) via `geodata::soil_world()` — fetched if available, skipped
(non-blocking) if not.

## Variable selection: two steps, mirroring geoSABINA's actual `select_cov()`

`R/04_variable_selection.R` replicates the real two-step procedure used
inside geoSABINA's `sabinaNSDM` package (`VarSelection.R` → `select_cov()`),
confirmed by reading that source directly rather than just the paper's prose:

- **Step A — correlation filtering**: `usdm::vifcor(th=0.7)`, excluding any
  predictor correlated above `|r|=0.7` with another. Functionally the same
  job as their `covsel::covsel.filteralgo()`; kept as `vifcor` since it was
  already installed and validated.
- **Step B — embedded, model-based ranking, capped at `MAX_PREDICTORS`
  (7)**: uses the **real `covsel` package** (`covsel::covsel.embed()`,
  algorithms `c("glm","gam","rf")` — GLM elastic-net, GAM, and regularized
  random forest, matching geoSABINA exactly, no algorithm dropped). Ranks
  the Step-A survivors by combined model importance against a background
  sample and keeps the top 7.

`MAX_PREDICTORS = 7` matches geoSABINA's **regional**-scale cap, not their
global-scale cap of 5 — this project's single, local-resolution dataset is
consistently treated as their "regional" scale throughout (see also
`AUC_DISCARD_THRESH` below).

`data/env/correlation_exclusions.csv` logs which predictors were dropped at
each step (`excluded_correlation` vs. `excluded_embedded_ranking`) so the
two-step process is auditable, not a black box.

## Modeling engine: `biomod2` directly, and `covsel` for selection — deliberately not the `sabinaNSDM` package itself

geoSABINA's own R package, `sabinaNSDM`, only supports its two
nested-hierarchy combination modes ("covariate" and "multiply"), both of
which require two independently-fit models at two genuinely different
spatial scales (global + regional). This pipeline has one occurrence
dataset at one resolution — there's no second scale to nest, and faking one
would be a fabricated input, not a legitimate second scale.

`biomod2` (which `sabinaNSDM` wraps internally) provides the same ensemble
mechanics — multiple algorithms, CV replication, per-metric filtering,
AUC-weighted combination — without forcing a nested structure that doesn't
apply here.

**`sabinaNSDM` itself was deliberately not installed**, even though its
`NSDM.Global()` function alone (without the nested-regional part) would
technically work single-scale: its `DESCRIPTION` pins `biomod2 (== 4.2-6)`
exactly, conflicting with the `biomod2` 4.3.4.6 already installed and
validated across this entire pipeline (this project already hit one real
cross-version API break — `"ROC"` vs. `"AUCroc"` — so the risk is not
hypothetical). It also hard-requires `blockCV` and `sgsR` for spatial-CV
features this project doesn't use. And its own internal ensembling
(`em.by='all'`, flat `EMmean` pooled across all three algorithms) is
actually *less* faithful to the paper's stated AUC-weighted method than
`06_train_ensemble_sdm.R` already implements by hand.

**`covsel` (the variable-selection package `sabinaNSDM` calls internally)
was installed directly**, since it's a genuinely standalone package —
`Depends: data.table, stringi, RRF, glmnet, mgcv, parallel`, zero dependency
on `biomod2` or `sabinaNSDM`. Installed via
`remotes::install_github("N-SDM/covsel")` (GitHub-only, not on CRAN).

## Methodology mapping (vs. geoSABINA's described method)

| geoSABINA | This pipeline |
|---|---|
| GLM + GBM + RF ensemble, 10 CV reps, 80/20 split, AUC+TSS eval | Same algorithms/params via `BIOMOD_Modeling()` |
| Correlation filter + capped, embedded-importance-ranked selection (GLM+GAM+RF via `covsel`) | Same two steps, same `covsel` package, `MAX_PREDICTORS=7` (their regional-scale cap) |
| Discard replicates with AUC < threshold, average within algorithm | `BIOMOD_EnsembleModeling(em.by="algo", metric.select.thresh=0.7)` — **0.7**, matching geoSABINA's actual regional-scale threshold (their global-scale model uses 0.8; this dataset is treated as regional throughout, consistent with the `MAX_PREDICTORS` choice above) |
| Weight the 3 algorithms by mean AUC into final ensemble | Computed explicitly from surviving-replicate AUCs, combined via a `terra` weighted raster average (see `evaluation_metrics.csv` for the weights used) — more faithful to the paper's stated method than geoSABINA's own current code, which does a flat unweighted pool (`em.by='all'`, `EMmean`) |
| CHELSA 19 bioclim + SoilGrids edaphic | Same sources, clipped to SE Asia instead of Spain |
| 250m elevation-based downscaling of CHELSA | **Not done** — confirmed Spain-only infrastructure (`database/env_variables/02_climate_downscalling250m.R` hardcodes a Spain DEM + Spain UTM zone, no Southeast Asia equivalent available); CHELSA's native resolution is used directly |
| 10,000 pseudo-absences/species | **1,000/species, 3 PA sets** — see below |
| Continuous + TSS-binary + ROC-binary + uncertainty (`EMcv`) maps | Same 4 output types — `suitability_continuous.tif`, `suitability_binary_tss.tif`, `suitability_binary_roc.tif`, `suitability_uncertainty.tif` |
| Current + 4 future climate scenarios | **Current only** |

### Pseudo-absence count: 1,000/species, not 10,000

geoSABINA's 10,000/species figure was calibrated for a national-scale,
high-density Spanish dataset. This pipeline's species have 106-213 presence
points — an order of magnitude below what 10,000 background points would
be proportionate to. Barbet-Massin et al. (2012, *Methods in Ecology and
Evolution*) found tree-based learners (GBM, RF) perform best with
pseudo-absence counts closer to the presence count, rather than very large
sets that can bias them toward predicting "absence"; GLM tolerates larger
sets. 1,000 (roughly 5-10x presence count) is a middle ground: enough for
GLM's background characterization without destabilizing GBM/RF class
balance. This is a deliberate, stated substitution — not an oversight.

## Out of scope

- Future/projected climate scenarios (current climate only).
- Species beyond the 5-species proof-of-concept set.
- Live Laravel/microservice coupling — the pipeline still runs standalone
  and offline; only its finished outputs (analytical `.tif` rasters plus
  stage 09's metadata) get published into the website, by a separate
  command on the Laravel side.
- Any React/frontend rendering code — this is scripts +
  file outputs only.
- Hydrological or solar radiation variables.
- `sabinaNSDM`'s nested two-scale architecture (see above for why).
- Automated retraining/scheduling.
- Production-grade raster download caching.

## Known limitations

- Single occurrence-dataset resolution — no true nested global+regional
  scales the way geoSABINA has for Spain.
- If the CHELSA-vs-WorldClim fallback triggers, results use a coarser,
  non-orographically-downscaled climate source — check
  `data/env/source_used.txt`.
- The 250m elevation-based downscaling geoSABINA applies to CHELSA is not
  ported (Spain-only infrastructure — see methodology table above);
  predictors are used at CHELSA's native resolution.
- SoilGrids' native Homolosine projection must be (and is) explicitly
  reprojected before use — never assume WGS84 for a fetched layer.
- The embedded selection step (Step B) uses a background sample of 5,000
  random points within the correlation-filtered predictor stack's non-NA
  area for ranking purposes only — a lighter-weight sample than the full
  modeling pseudo-absence set generated per-species in stage 06 (by design;
  Step B only needs to characterize broad environmental variability, not
  match the modeling PA set exactly).
- The weakest of the 5 POC species (fewest post-QC points) will have wider
  uncertainty in its evaluation metrics than the strongest.

## Outputs

Per species, under `outputs/<species>/`:
- `suitability_continuous.tif` — 0-1 continuous suitability, current climate.
- `suitability_binary_tss.tif` — binary presence/absence at the
  TSS-maximizing threshold.
- `suitability_binary_roc.tif` — binary presence/absence at the
  AUC/ROC-maximizing threshold (geoSABINA outputs both; this pipeline
  previously only had the TSS version).
- `suitability_uncertainty.tif` — coefficient of variation (sd/mean) across
  the 3 per-algorithm suitability rasters, mirroring geoSABINA's `EMcv`
  output — a per-pixel "how much do the algorithms disagree here" layer.
- `evaluation_metrics.csv` — per-algorithm mean/SD AUC and TSS across
  surviving CV replicates, replicate discard counts, and the final ensemble
  weights.
- `variable_importance.csv` — permutation-based variable importance.
- `qa_plots/` — occurrence points overlaid on the suitability raster.
- `previews/` — colored PNG renders of the 4 rasters above (viridis for
  continuous, green/grey for binary, inferno for uncertainty), each with a
  legend. The `.tif` files are single-band numeric rasters with no color
  ramp baked in, so a plain image viewer renders them grayscale; these PNGs
  are for quick viewing/sharing only — the `.tif` files remain the
  analytical source of truth. Generated by `R/08_generate_color_previews.R`.

`outputs/summary_metrics_all_species.csv` gives the cross-species overview.

## Verification checklist

**Quantitative:**
- Per-algorithm mean CV AUC >= 0.7 (matching geoSABINA's own regional-scale
  discard threshold — see `AUC_DISCARD_THRESH` in `config.R`) — treat lower
  as a suspect run.
- TSS >= 0.4 as a secondary floor.
- `metric.select.thresh` should discard *some* but not *all* replicates per
  algorithm — all-discarded means broken data, none-discarded across every
  replicate may mean the filter isn't wired correctly.
- `qc_flags.csv` contains the known `lon=11.8` *D. oblongifolius* record
  with the correct exclusion reason.
- Exactly `MAX_PREDICTORS` (7) variables survive into `predictors_selected.tif`
  (or fewer than 7 if Step A's correlation filter alone already reduced the
  set below the cap, in which case Step B is skipped and logged as such).

**Spatial / ecological plausibility:**
- QA plots: occurrence points should cluster in medium-high suitability
  areas more often than chance.
- Binary suitable-area fraction (TSS and ROC versions) should each be
  roughly 2%-70% of the masked study area — either extreme suggests a
  broken threshold. The two versions won't match exactly (different
  thresholds) but shouldn't be wildly different for a well-behaved model.
- Uncertainty (`suitability_uncertainty.tif`) should generally be lower in
  the core of the suitable range and higher toward the edges — uniformly
  high CV everywhere would suggest the three algorithms disagree badly
  (an unstable model), not just normal edge uncertainty.
- Malaysia/Brunei (plurality of records) should generally show elevated
  suitability relative to sparsely-represented areas (Taiwan, Bangladesh).

**Structural:**
- All rasters feeding a model pass `terra::compareGeom()` (catches
  CRS/resolution/extent mismatches).
- Output GeoTIFFs open cleanly, correct extent/CRS, no all-NA/all-zero
  rasters.
- `evaluation_metrics.csv` and `summary_metrics_all_species.csv` are
  non-empty with one row per species/algorithm as expected.
