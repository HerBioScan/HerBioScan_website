# Dipterocarpus SDM Pipeline

A standalone R pipeline that trains ensemble species distribution models
(SDMs) for every *Dipterocarpus* species with sufficient occurrence data,
using this project's own GBIF occurrence data (combined from
`create_mock_data/0021433-260806074905277/occurrence.txt` and
`create_mock_data/0020069-260806074905277/occurrence.txt` -- see
`OCCURRENCE_FILES` in `config.R`) and newly-sourced environmental
layers for Southeast Asia.

This grew out of reading the geoSABINA paper (a Spanish plant-ecology
database built on an ensemble SDM methodology) and later the real source of
both `geoSABINA/database` and its `sabinaNSDM` R package. geoSABINA's own
data (Spanish species, Spanish climate/soil layers) can't be reused directly
— no species or geographic overlap with Dipterocarpus. What this pipeline
replicates is the **method** — an ensemble SDM approach, weighted by AUC —
with specific choices (algorithms, thresholds, variable selection) decided
independently for this project's own data and instructions rather than
copied wholesale from Spain's dataset; see "Modeling engine" and
"Methodology mapping" below for exactly which choices matched and which
didn't, and why.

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

## Running on a bigger machine

Training/projecting all ~65 species (vs. the original 5-species proof of
concept) is a much longer job, so `07_train_ensemble_sdm.R` and
`08_project_current.R` — the two stages that do real per-species work —
parallelize across species via `R/parallel_utils.R`'s `run_per_species()`,
using a `parallel::makeCluster()` PSOCK cluster sized by `config.R`'s
`N_WORKERS` — defaults to half the machine's cores (`parallel::detectCores()
%/% 2`), since running a worker per core-minus-one over-committed RAM in
practice (each worker holds its own copy of `predictors_masked.tif` plus
`biomod2`'s per-algorithm CV/PA model objects). Override with the
`SDM_N_WORKERS` env var on a machine known to have RAM to spare, e.g.
`$env:SDM_N_WORKERS = "6"` before `Rscript run_pipeline.R` in PowerShell.

A few things worth knowing before running this on a lab/shared machine:

- **GPU doesn't help here.** `biomod2`'s GLM/GAM/RF backends are all
  CPU-only; there's no GPU codepath in this stack. What matters is CPU
  cores and RAM.
- **Parallelism is species-level only**, not nested into `biomod2`'s own
  `nb.cpu` (left at its default, effectively 1, inside each worker) — with
  ~65 species and far fewer cores on any realistic machine, species-level
  parallelism alone saturates available cores without the complexity/risk
  of oversubscribing by parallelizing twice.
- **RAM, not cores, is the more likely limit.** Each worker holds one
  species' `biomod2` model/projection objects in memory at a time. On a
  machine with many cores but modest RAM, watch memory usage during the
  first few species and lower `SDM_N_WORKERS` if it's tight —
  `run_per_species()` also has a plain sequential fallback (used
  automatically when `N_WORKERS <= 1`) if parallel execution isn't viable
  at all on a given machine.
- **A worker dying (e.g. OOM) doesn't kill the whole run.** This happened in
  practice: a worker ran out of memory reading `predictors_masked.tif`,
  which broke its PSOCK socket and used to halt the entire batch outright
  (that failure is at the `pblapply`/socket level, above the per-species
  `tryCatch` that only catches errors inside a worker's own R code).
  `run_per_species()` now catches that, tears down and restarts the
  cluster, and retries — both `07_train_ensemble_sdm.R` and
  `08_project_current.R`'s worker functions skip species whose outputs
  already exist on disk, so a retry only redoes the species that hadn't
  finished, not the whole batch. After 3 restart attempts it gives up and
  errors out for real, rather than retrying forever.
- **PSOCK, not FORK**, since Windows doesn't support `FORK` clusters — this
  also means each worker is a genuinely separate R process that re-sources
  `config.R`/`R/utils.R` and reloads `predictors_masked.tif` itself (a
  `SpatRaster`'s underlying pointer can't be shared across a PSOCK process
  boundary), not something to "fix" if you see it happening in the logs.
- **Progress is visible two ways at once, live in the terminal**: a
  `pbapply`-driven progress bar tracks how many of the stage's species are
  done, and each worker's own `log_msg()` lines (species name, AUC/TSS,
  etc.) print live too, since the cluster is created with `outfile = ""`.
  Because both write to the same terminal from different processes, the
  bar can occasionally get interrupted and restart on a new line when a
  detail line lands mid-render — a cosmetic overlap, not a bug or a sign
  something's stuck. Stages before `06` and after `07` don't have this
  because they aren't parallelized and just print `log_msg()` lines
  directly, no bar.
- **If you're running via a VS Code Remote (SSH/Tunnels) terminal to the
  lab machine**, note that a dropped connection can take the integrated
  terminal's shell — and any `Rscript` running directly inside it — down
  with it, since it's a foreground child of that shell. For a run expected
  to take hours, launch it detached instead of running it directly in the
  terminal, e.g.:
  ```powershell
  Start-Process Rscript -ArgumentList "run_pipeline.R" `
    -RedirectStandardOutput out.log -RedirectStandardError err.log -WindowStyle Hidden
  ```
  This keeps the job running independent of the VS Code connection; reopen
  `out.log` after reconnecting to check progress — the same progress
  bar/detail-line output described above lands there too, just as static
  text rather than a live-updating bar. `07`'s existing
  skip-if-already-exported logic (see "Outputs" below) makes it safe to
  reconnect and simply resume either way.

## Species (dynamic, full list)

The species list is **derived from the data itself**, not hardcoded:
`R/01_extract_occurrences.R` reads every distinct, non-blank `species` value
out of `occurrence.txt` (65 distinct *Dipterocarpus* species as of writing,
with raw record counts ranging from ~620 down to single digits) and writes
it to `data/occurrence_extracted/species_list.csv` — the canonical list
every downstream stage reads.

Not every species has enough data to model. After QC (`02`) and spatial
thinning (`03b`), each species' final point count is compared against
`MIN_POINTS_PER_SPECIES` (50); species below the floor are skipped and
logged (not a pipeline failure) via `data/occurrence_thinned/thinning_log.csv`'s
`modelable` column — every stage from `04` onward reads exactly that
species set. There is no more fixed 5-species list or single hardcoded
fallback species — that design didn't generalize once every species in the
dataset is attempted.

**Known data caveat, not auto-resolved:** `Dipterocarpus caudifer` and
`Dipterocarpus caudiferus` both appear as distinct entries in the source
data and are likely the same taxon under a spelling/synonym variant. No
automatic merging is performed (that would require taxonomic-authority
lookup, out of scope here) — both are modeled independently if they clear
the floor. Worth a manual check before treating either's results as
authoritative.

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

**Required** (not optional): SoilGrids edaphic variables (pH, nitrogen,
sand, organic carbon) via `geodata::soil_world()`. This is exactly the
variable set `geoSABINA/database`'s own `env_variables/01_soilgrids.R`
fetches — confirmed by reading that source directly, and it has no
skip-on-failure path either. Retried once on failure; the pipeline aborts
rather than silently proceeding with climate-only predictors if it still
fails. The candidate predictor set is otherwise unchanged from before
(19 CHELSA + 4 SoilGrids = 23) — "use all available environmental
variables" was confirmed to mean matching `geoSABINA/database`'s actual
fetching code exactly, and that code doesn't cover hydrological or solar
radiation variables (those were produced via proprietary ArcGIS tooling
outside the repo) or anything beyond these two sources.

## Spatial thinning

`R/03b_thin_coordinates.R` runs after environmental data is fetched (it
needs to know which raster resolution is actually in play — CHELSA or the
WorldClim fallback differ) and before variable selection. For each species,
it keeps only the first occurrence point per predictor raster cell
(`terra::cellFromXY()` + `duplicated()`), dropping the rest — this mirrors
`sabinaNSDM::NSDM.FormattingData()`'s actual current thinning method
(raster-cell dedup at the covariate's native resolution, confirmed by
reading the real source — not the `ecospat`-based approach the paper
describes, which the package itself dropped in v1.1.0) and matches
`geoSABINA/database`'s own `sdms_trees.R`, which explicitly calls
`NSDM.FormattingData(..., Min.Dist.Global="resolution")` at the modeling
stage.

This closes a real gap: without it, multiple occurrence points landing in
the same predictor pixel would pseudo-replicate in training — a genuine
risk for herbarium data, which commonly clusters at easily-accessible
collection sites. Dropped points are logged (never silent) to
`data/occurrence_thinned/thinning_flags.csv`.

This stage also makes the **authoritative** `MIN_POINTS_PER_SPECIES` floor
decision (thinning is the last step that can reduce a species' point
count): `data/occurrence_thinned/thinning_log.csv`'s `modelable` column is
the single source every downstream stage (`04` onward) reads to know which
species to process.

## Variable selection: correlation filtering only, mirroring geoSABINA's actual `select_cov()` Step A

`R/04_variable_selection.R` uses the real `covsel::covsel.filteralgo()` —
confirmed by reading `sabinaNSDM`'s actual `VarSelection.R` → `select_cov()`
source directly, not just the paper's prose — run on presence **and**
background points combined (5,000 background points, generated once and
shared for this step), matching how the real function is actually called
in every verified instance. Any predictor correlated above `|r|=0.7`
(`corcut`, `config.R`) with another is excluded.

**There is deliberately no predictor-count cap** (what `select_cov()` calls
Step B — embedded, model-based ranking via `covsel::covsel.embed()`, capped
at a fixed number of variables). This pipeline previously had one
(`MAX_PREDICTORS=7`, matching `geoSABINA/database`'s regional-scale cap),
but per instruction to train on **all available environmental variables**,
that cap has been removed entirely — whatever survives correlation
filtering is used, uncapped. The correlation filter itself still runs: it
only removes truly redundant/collinear duplicate predictors (a numerical
necessity for GLM), which isn't "not using" variables, just not
double-counting near-identical ones.

`data/env/correlation_exclusions.csv` logs every predictor's status
(`excluded_correlation` vs. `retained`) so the process stays auditable.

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
`07_train_ensemble_sdm.R` already implements by hand.

**`covsel` (the variable-selection package `sabinaNSDM` calls internally)
was installed directly**, since it's a genuinely standalone package —
`Depends: data.table, stringi, RRF, glmnet, mgcv, parallel`, zero dependency
on `biomod2` or `sabinaNSDM`. Installed via
`remotes::install_github("N-SDM/covsel")` (GitHub-only, not on CRAN).

## Methodology mapping (vs. `geoSABINA/database`'s actual real source, and `sabinaNSDM`'s own package defaults)

The framing below is "matches" / "independently decided" rather than
uniformly "matches geoSABINA" — some choices deliberately follow
`geoSABINA/database`'s specific driver-script overrides, some deliberately
use `sabinaNSDM`'s own package defaults instead (when the Spain-specific
override had no independent justification for this dataset), and some are
dictated by this project's own data/instructions rather than either source.
See "Modeling engine" above for the general framework used to decide which.

| geoSABINA / sabinaNSDM (real source) | This pipeline | Why |
|---|---|---|
| `geoSABINA/database`'s `sdms_trees.R`: GLM + GBM + RF ensemble | **GLM + GAM + RF** | More robust to `biomod2`'s un-tuned `"bigboss"` defaults at this sample size; better ensemble diversity (3 distinct modeling paradigms vs. 2-of-3 tree-based) — an independent choice for this dataset, not a copy of either source |
| 10 CV reps, 80/20 split, AUC+TSS eval | Same, via `BIOMOD_Modeling()` | Package default and `geoSABINA/database`'s explicit choice agree |
| Correlation filter (Step A) + capped, embedded-importance-ranked selection (Step B, `MAX_PREDICTORS=7`) | Step A only (`covsel::covsel.filteralgo()`, presence+background combined, `corcut=0.7`) — **no cap** | Matches `select_cov()`'s real Step A exactly; Step B removed per instruction to use all available environmental variables |
| `sabinaNSDM` package default `metric.select.thresh=0.8` (same for Global/Regional/Covariate); `geoSABINA/database`'s `sdms_trees.R` explicitly overrides Regional/Covariate to 0.7 | **0.8** (package default, uniformly) | The 0.7 override was a judgment call tied to Spain's regional dataset specifically, with no independent justification for Dipterocarpus/SE Asia — the package's own default is the more defensible choice here |
| Weight the 3 algorithms by mean AUC into final ensemble | Computed explicitly from surviving-replicate AUCs, combined via a `terra` weighted raster average (see `Values/<dotname>._replica.csv` for the weights used) | More faithful to the geoSABINA paper's stated AUC-weighted method than `sabinaNSDM`'s own actual current code, which does a flat unweighted pool (`em.by='all'`, `EMmean`) — confirmed by reading `GeneralModel.R` directly |
| No thinning in `geoSABINA/database`'s occurrence scripts beyond exact-duplicate removal at the modeling stage; `NSDM.FormattingData(..., Min.Dist.Global="resolution")` thins at the covariate's native resolution | Raster-cell dedup at native resolution (`03b_thin_coordinates.R`) | Matches `sabinaNSDM`'s actual current thinning method and `geoSABINA/database`'s explicit call at the modeling stage — this was previously missing entirely, a real gap |
| `geoSABINA/database`'s `env_variables/`: CHELSA 19 bioclim + SoilGrids (nitrogen/pH/sand/organic carbon, 4 vars) | Same sources, same variable set, clipped to SE Asia instead of Spain; SoilGrids now required not optional | Confirmed to be exactly what `geoSABINA/database`'s real fetching code covers — no hydrological/solar-radiation code exists in that repo either |
| 250m elevation-based downscaling of CHELSA | **Not done** — CHELSA's native resolution used directly | Confirmed Spain-only infrastructure (`env_variables/02_climate_downscalling250m.R` hardcodes a Spain DEM + Spain UTM zone, no Southeast Asia equivalent available) |
| 10,000 pseudo-absences/species | **1,000/species, 3 PA sets** | See "Pseudo-absence count" below |
| Continuous + TSS-binary + ROC-binary + uncertainty (`EMcv`) maps | Same 4 output types, plus a P10-binary map — `Projections/<dotname>.Current.tif`, `.bin.TSS.tif`, `.bin.ROC.tif`, `.bin.P10.tif`, `.EMcv.tif` | — |
| Current + 4 future climate scenarios | Current + 15 future scenarios (5 CMIP6 GCMs x 3 SSPs x the nearest period, 2011-2040 only) | Narrowed from all 3 CMIP6 periods to the nearest one per project decision — see `09_project_future_scenarios.R` |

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
- Species that don't clear `MIN_POINTS_PER_SPECIES` after QC+thinning —
  skipped and logged (`thinning_log.csv`), not modeled.
- Taxonomic resolution of the `Dipterocarpus caudifer`/`caudiferus`
  possible-synonym pair — documented as a caveat above, not auto-merged.
- Populating the Laravel `plant_species` table for newly-added species —
  `sdm:publish` requires matching entries to publish results; that's a
  separate, downstream task on the app side, not part of this pipeline.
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
- SoilGrids is now a required fetch: if it fails twice in a row, the whole
  pipeline aborts rather than silently proceeding with climate-only
  predictors. This is a deliberate tradeoff (matches `geoSABINA/database`'s
  own fetching code, which has no skip-on-failure path either) but means a
  transient network issue can block an entire run rather than degrading
  gracefully.
- Species vary enormously in occurrence count (raw records from ~620 down
  to single digits across the full list) — species with fewer post-thinning
  points will have noticeably wider uncertainty in their evaluation metrics
  than well-sampled ones. Species below `MIN_POINTS_PER_SPECIES` are
  skipped entirely rather than modeled with too little data.
- Running the full species list (potentially 40-60+ species clearing the
  floor, vs. the original 5-species proof of concept) takes substantially
  longer end-to-end. `08_project_current.R`'s existing per-species
  skip-if-already-exported logic makes a full run safely
  resumable/interruptible if it needs to be split across sessions.
- `Dipterocarpus caudifer`/`Dipterocarpus caudiferus` are modeled as two
  separate species despite likely being the same taxon under a naming
  variant — see "Species" above.

## Outputs

Per species, under `outputs/<slug>/` (e.g. `outputs/Dipterocarpus_alatus/`).
File naming inside follows geoSABINA/sabinaNSDM's own convention
(`RegionalModel.R:68-70`, adapted for this pipeline's single-scale design —
no Global/Regional folder layer), using the species' dot-form name (e.g.
`Dipterocarpus.alatus`, `species_dotname()` in `R/utils.R`):

- `Projections/<dotname>.Current.tif` — 0-1 continuous suitability, current
  climate.
- `Projections/<dotname>.bin.TSS.tif` — binary presence/absence at the
  TSS-maximizing threshold.
- `Projections/<dotname>.bin.ROC.tif` — binary presence/absence at the
  AUC/ROC-maximizing threshold (geoSABINA outputs both; this pipeline
  previously only had the TSS version).
- `Projections/<dotname>.bin.P10.tif` — binary presence/absence at the
  10th-percentile-training-presence threshold (pipeline extension beyond
  sabinaNSDM, kept in the same dot-suffix naming style).
- `Projections/<dotname>.EMcv.tif` — coefficient of variation (sd/mean)
  across the 3 per-algorithm suitability rasters, mirroring geoSABINA's
  `EMcv` output — a per-pixel "how much do the algorithms disagree here"
  layer.
- `Projections/<dotname>.<scenario_name>.tif` (+ `.bin.TSS/.ROC/.P10.tif`,
  `.EMcv.tif`) — the same 5 layers projected onto each future-climate
  scenario (`09_project_future_scenarios.R`, unconditional -- part of
  every routine pipeline run), binarized with the *fixed* current-climate
  cutoffs rather than scenario-specific ones, same folder as the current
  files (matching sabinaNSDM's own convention exactly).
- `Values/<dotname>._replica.csv` — per-algorithm mean/SD AUC and TSS
  across surviving CV replicates, replicate discard counts, and the final
  ensemble weights.
- `Values/<dotname>._indvar.csv` — permutation-based variable importance.
- `Values/<dotname>._ensemble.csv` — the species-level ensemble summary row
  (AUC/TSS/Boyce, cutoffs, suitable-area fractions, mean CV) — also what
  `09_project_future_scenarios.R` reads back for the fixed cutoffs above.
- `qa_plots/` — occurrence points overlaid on the suitability raster.
- `web/species.json`, `web/bounds.json`, `web/metrics.json` — metadata for
  the website's `sdm:publish` command, covering only the continuous
  suitability layer (the one layer the website actually renders). Read
  from `Projections/<dotname>.Current.tif`, written additively without
  touching any `.tif` output. Generated by `R/10_export_web_assets.R`.
- `web/<dotname>.<suffix>.web.tif` (one per published layer — `Current`
  plus every future scenario) — downsampled, compressed copy of the
  matching `Projections/<dotname>.<suffix>.tif`, for `sdm:publish` to
  upload instead of the full-resolution analytical raster. **Not
  generated by this R pipeline** — see "Web-optimized raster export"
  below.

Pipeline-wide (not per-species), under `outputs/env_lookup/`:

- `predictors_lookup.bin`, `predictors_lookup.json` — downsampled,
  pixel-interleaved lookup grid of the 9 environmental variables the
  map-click feature needs, read from `data/env/predictors_full.tif` (an
  early-pipeline intermediate, not generated by the stages above). **Not
  generated by this R pipeline** — see "Environmental-conditions lookup
  export" below.
- `previews/` — colored PNG renders of the 5 current-climate rasters above
  (viridis for continuous, green/grey for binary, inferno for
  uncertainty), each with a legend. The `.tif` files are single-band
  numeric rasters with no color ramp baked in, so a plain image viewer
  renders them grayscale; these PNGs are for quick viewing/sharing only —
  the `.tif` files remain the analytical source of truth. Generated by
  `R/11_generate_color_previews.R`.

`outputs/summary_metrics_all_species.csv` gives the cross-species overview.

## Web-optimized raster export (run after this pipeline, not part of it)

**Why this exists:** `/species-distribution` was taking ~20 seconds to load
a species. The cause: `SuitabilityMapLayer.tsx` fetches
`Projections/<dotname>.Current.tif` whole and decodes it client-side before
rendering anything, and that file is the model's native prediction grid —
e.g. 8737x4909 px (~43M cells) for `Dipterocarpus_alatus`, 20-48MB on disk,
decoding to a ~170MB array in the browser. A Leaflet map can't show
anywhere near that much detail (`georaster-layer-for-leaflet` itself caps
render resolution at 256px per tile), so nearly all of that is wasted
bytes on every page load. Full analysis:
[`RASTER_WEB_OPTIMIZATION_REPORT.md`](RASTER_WEB_OPTIMIZATION_REPORT.md).

**What it does:** `scripts/export_web_rasters.py` reads each already-written
`Projections/<dotname>.<suffix>.tif` (the current-climate layer and every
future scenario) and writes a downsampled (longest side capped at 1400px),
DEFLATE-compressed copy to `web/<dotname>.<suffix>.web.tif` —
**~35-40x smaller**, with the exact same value meaning (float32, 0-1
suitability, `NaN` nodata, same CRS/bounds) so nothing downstream needs to
know the difference. The original analytical `.tif` files are never
modified.

**Why Python, not another R stage:** the actual size reduction needs a
raster-processing tool that can resample + recompress a GeoTIFF correctly
(dimensions, CRS, nodata all have to stay consistent) — this project's only
other raster-processing capability is R's `terra` (which bundles GDAL
internally, not reachable outside R). Doing it in Python via `rasterio`
keeps this step decoupled from the R pipeline on purpose, so it can be
rerun, skipped, or swapped out without touching `R/*.R` at all.

**How to run**, once `outputs/` exists (first time only, needs its own
venv — this is deliberately not an R dependency):

```
cd sdm_pipeline
py -m venv .venv
./.venv/Scripts/python.exe -m pip install -r requirements.txt
./.venv/Scripts/python.exe scripts/export_web_rasters.py
```

Pass a species folder name to process just one (e.g. after a pipeline
rerun for a single species): `export_web_rasters.py Dipterocarpus_alatus`.
Safe to rerun any time outputs change — it always overwrites its own
`web/*.web.tif` files, never the analytical source.

Then publish as usual (`cd ../herbarium_digitisation && php artisan
sdm:publish`) — `PublishSdmOutputs.php` automatically prefers
`web/*.web.tif` when present and falls back to the raw `Projections/*.tif`
for any species this script hasn't been run on yet, so publishing never
hard-fails on a missing web-optimized copy.

## Environmental-conditions lookup export (needs `data/env/`, not just `outputs/`)

**Why this exists:** clicking anywhere on `/species-distribution`'s map
shows local climate/soil values (`EnvironmentalConditionController`'s
"Environmental Conditions" panel). That used to shell out to `Rscript
R/query_env_point.R <lng> <lat>` live, per click — broken wherever Laravel
runs without R installed and `sdm_pipeline/` mounted next to it, which is
exactly the Docker deployment (confirmed: no R in `docker/app/Dockerfile`,
no `sdm_pipeline` volume mount, none of `SDM_PIPELINE_ROOT`/`RSCRIPT_PATH`/
`R_LIBS_USER` configured anywhere — it 500s there; same finding, from the
page's side, in [`handover/pages/species-distribution.md`](../handover/pages/species-distribution.md)'s
failure case #1).

**What it does:** `scripts/export_env_lookup.py` reads the 9 bands
`EnvironmentalConditionController::VARIABLE_META` needs (`bio2`, `bio4`,
`bio10`, `bio16`, `bio18`, `bio19`, `soc`, `sand`, `nitrogen` — matched by
GDAL band description, the names `R/03_fetch_environmental_data.R` sets)
out of `data/env/predictors_full.tif`, downsamples them the same
nodata-aware way as `export_web_rasters.py`, and writes a small
pixel-interleaved binary grid + JSON sidecar to `outputs/env_lookup/`.
`EnvironmentalConditionController` then does a single `fseek()`+`fread()`
per map click against a local cached copy — no R, no subprocess, no live
raster read.

**Important: this needs `data/env/predictors_full.tif`, which is a
different thing from the `outputs/` folder most machines have.** It's an
early-pipeline intermediate (`R/03_fetch_environmental_data.R`'s output),
gitignored. **Fixed 2026-10-28**: `python fetch_models.py --sdm` (repo root)
now fetches it too (`sdm_pipeline/data/env/predictors_full.tif`, ~1.82GB,
uploaded as a plain file on the HF repo), alongside `outputs/` — previously
that flag only covered `outputs/`, so anyone who got `outputs/` via a
teammate hand-off had nothing for this script to read. If you'd rather not
use `fetch_models.py`, the alternatives still work: copy
`data/env/predictors_full.tif` in from a machine that ran the pipeline's
early stages, or run `Rscript R/03_fetch_environmental_data.R` yourself
(needs R/RTools and internet access to CHELSA/WorldClim/SoilGrids).
`sdm:publish` already handles the "not generated yet" case gracefully — it
just skips publishing the lookup grid and the controller returns a clean
500 rather than crashing.

**How to run**, once `data/env/predictors_full.tif` exists (`python
fetch_models.py --sdm` from the repo root, or one of the alternatives
above; same Python venv as `export_web_rasters.py`):

```
cd sdm_pipeline
py -m venv .venv                                         # if not already created
./.venv/Scripts/python.exe -m pip install -r requirements.txt
./.venv/Scripts/python.exe scripts/export_env_lookup.py
cd ../herbarium_digitisation && php artisan sdm:publish --force
```

Re-run `export_env_lookup.py` any time `predictors_full.tif` changes, then
re-publish — same pattern as the raster export above.

## Verification checklist

**Quantitative:**
- Per-algorithm mean CV AUC >= 0.8 (`sabinaNSDM`'s own package default —
  see `AUC_DISCARD_THRESH` in `config.R`) — treat lower as a suspect run.
- TSS >= 0.4 as a secondary floor.
- `metric.select.thresh` should discard *some* but not *all* replicates per
  algorithm — all-discarded means broken data, none-discarded across every
  replicate may mean the filter isn't wired correctly.
- `qc_flags.csv` contains the known `lon=11.8` *D. oblongifolius* record
  with the correct exclusion reason.
- `species_list.csv` lists every distinct, non-blank species found in
  `occurrence.txt`.
- `thinning_log.csv` has one row per species in `species_list.csv`, with
  `n_after <= n_before` and a `modelable` flag — not all-`FALSE`.
- `correlation_exclusions.csv` has only two status values
  (`excluded_correlation`/`retained`) and `predictors_selected.tif`'s band
  count is uncapped (whatever the correlation filter leaves, not fixed at
  a specific number).
- `outputs/summary_metrics_all_species.csv` has one row per species marked
  `modelable` in `thinning_log.csv` — no fewer (silently skipped), no more
  (a skipped species leaking through).

**Spatial / ecological plausibility:**
- QA plots: occurrence points should cluster in medium-high suitability
  areas more often than chance.
- Binary suitable-area fraction (TSS and ROC versions) should each be
  roughly 2%-70% of the masked study area — either extreme suggests a
  broken threshold. The two versions won't match exactly (different
  thresholds) but shouldn't be wildly different for a well-behaved model.
- Uncertainty (`Projections/<dotname>.EMcv.tif`) should generally be lower in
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
- `Values/<dotname>._replica.csv` and `summary_metrics_all_species.csv` are
  non-empty with one row per species/algorithm as expected.
