# =====================================================
# CONFIG: shared constants for the Dipterocarpus SDM pipeline
# =====================================================
# Single source of truth for species list, study extent, CRS,
# pseudo-absence/CV parameters, and file paths. Every script
# in R/ sources this file first.

# ---- Paths -------------------------------------------------
PIPELINE_ROOT <- normalizePath(getwd())

# The single combined 0068426-... GBIF download this used to point at
# has been replaced upstream (create_mock_data/) by two separate
# per-basis downloads -- 0021433-... (PRESERVED_SPECIMEN, feeds
# herbarium_sheet/) and 0020069-... (HUMAN_OBSERVATION, feeds
# field_photo/). Both are read and combined by
# 01_extract_occurrences.R so the SDM pipeline still trains on every
# real coordinate GBIF has, not just one basis-of-record subset.
OCCURRENCE_FILES <- normalizePath(c(
  file.path(PIPELINE_ROOT, "..", "create_mock_data",
            "0021433-260806074905277", "occurrence.txt"),
  file.path(PIPELINE_ROOT, "..", "create_mock_data",
            "0020069-260806074905277", "occurrence.txt")
), mustWork = FALSE)

DIR_OCC_EXTRACTED <- file.path(PIPELINE_ROOT, "data", "occurrence_extracted")
DIR_OCC_QC        <- file.path(PIPELINE_ROOT, "data", "occurrence_qc")
DIR_OCC_THINNED   <- file.path(PIPELINE_ROOT, "data", "occurrence_thinned")
DIR_ENV            <- file.path(PIPELINE_ROOT, "data", "env")
DIR_OUTPUTS         <- file.path(PIPELINE_ROOT, "outputs")
# Defined here (not just in run_pipeline.R) so PSOCK cluster workers --
# which only source config.R + utils.R, not run_pipeline.R itself -- can
# also resolve it, for their own per-worker log files (see
# R/parallel_utils.R's new_cluster()).
DIR_LOGS           <- file.path(PIPELINE_ROOT, "logs")

SPECIES_LIST_FILE <- file.path(DIR_OCC_EXTRACTED, "species_list.csv")
THINNING_LOG_FILE <- file.path(DIR_OCC_THINNED, "thinning_log.csv")

# ---- Species -------------------------------------------------
# Full species list is derived dynamically from OCCURRENCE_FILE by
# 01_extract_occurrences.R (every distinct, non-blank `species` value,
# written to SPECIES_LIST_FILE) rather than hardcoded here -- every
# species present in the source data is attempted. 03b_thin_coordinates.R
# then decides per-species whether there's enough data to model (see
# MIN_POINTS_PER_SPECIES below and THINNING_LOG_FILE's `modelable`
# column) -- there is no single hardcoded fallback species; species
# below the floor are simply skipped and logged. See README.md
# "Species" section for the full rationale.
MIN_POINTS_PER_SPECIES <- 50

# Second tier above the modelable floor: species at or above this many
# post-thin points get flagged "high" confidence in THINNING_LOG_FILE's
# confidence_tier column, species in [MIN_POINTS_PER_SPECIES, this) get
# "moderate". No repo precedent for this exact split (neither sabinaNSDM
# nor geoSABINA/database gates by sample size at all) -- literature
# commonly cites practical floors around 15-30 points for regression-style
# SDMs and higher for tree-based/ML methods (van Proosdij et al. 2016,
# Ecography), so 100 as the "high confidence" line is a judgment call for
# this dataset's point-count distribution, not a repo- or paper-derived
# number.
MIN_POINTS_HIGH_CONFIDENCE <- 100

# ---- Spatial extent / CRS -----------------------------------
# Generous Southeast Asia envelope covering all represented countries
# (MY, ID, PH, TH, BN, VN, MM, IN, LK, KH, LA, SG, CN, BD, TW) plus
# margin. Deliberately excludes the confirmed lon=11.8 (West Africa)
# outlier as a first-pass filter.
STUDY_EXTENT <- c(xmin = 68, xmax = 142, ymin = -12, ymax = 30)

TARGET_CRS <- "EPSG:4326"

STUDY_COUNTRIES_ISO3 <- c(
  "MYS", "IDN", "PHL", "THA", "BRN", "VNM", "MMR", "IND",
  "LKA", "KHM", "LAO", "SGP", "CHN", "BGD", "TWN"
)

# ---- Environmental data source --------------------------------
# CHELSA v2.1 bioclim (1981-2010 climatology), cloud-optimized GeoTIFFs.
CHELSA_BASE_URL <- "https://os.zhdk.cloud.switch.ch/chelsav2/GLOBAL/climatologies/1981-2010/bio"
CHELSA_N_BIOVARS <- 19

# A single windowed /vsicurl/ read for the full study extent (~44.7M cells)
# takes 30-70+ minutes on a slow/unstable connection, and any mid-transfer
# blip loses all of that progress on retry. Splitting each band's fetch into
# a grid of smaller sub-extents (mosaicked back together after) means a blip
# only costs one sub-tile's time, not the whole band -- see
# 03_fetch_environmental_data.R. c(cols, rows) = 9 sub-tiles per band.
CHELSA_TILE_GRID <- c(3, 3)

# Raised from 2 after observing a real run (2026-08-31) where individual
# sub-tile fetches kept failing and retrying for hours on a slow/unstable
# connection -- 2 attempts gave up far too early on a link that recovers if
# given enough tries. Shared by both R/utils.R's fetch_chelsa_subtile() and
# its two callers (03_fetch_environmental_data.R's fetch_chelsa_band(),
# 04_fetch_future_environmental_data.R's fetch_future_band()).
CHELSA_TILE_MAX_ATTEMPTS <- 15

# Disk-backed cache for individual CHELSA sub-tile fetches, keyed by the
# source URL's basename (which already varies uniquely per band/scenario) +
# tile index -- see R/utils.R's fetch_chelsa_subtile(). Persists successful
# tile fetches across pipeline restarts, so a fetch that dies partway
# through a band (or a scenario) doesn't have to re-download tiles it
# already fetched successfully -- finer-grained than 03/04's own per-band/
# per-scenario resumability, which only checked the *fully assembled*
# output file.
DIR_TILE_CACHE <- file.path(PIPELINE_ROOT, "data", "env_tile_cache")

# ---- Future-climate scenarios (CHELSA v2.1 CMIP6) --------------
# Same bucket/domain as CHELSA_BASE_URL above, different path structure
# (.../climatologies/<period>/<GCM>/<ssp>/bio/CHELSA_bio<N>_<period>_
# <gcm-lowercase>_<ssp>_V.2.1.tif) -- verified live (200 OK) against all 5
# GCMs, all 3 SSPs, two periods, multiple bio variables before this was
# written; see R/04_fetch_future_environmental_data.R for the exact URL
# builder.
CHELSA_FUTURE_BASE_URL <- "https://os.zhdk.cloud.switch.ch/chelsav2/GLOBAL/climatologies"
# Data-fetch only (04_fetch_future_environmental_data.R) -- the actual
# future-scenario projection stage that consumes this data
# (BIOMOD_EnsembleForecasting on already-trained models, mirroring
# sabinaNSDM's own new.env/Scenarios mechanism, GeneralModel.R:372-422) is
# 09_project_future_scenarios.R.
DIR_ENV_FUTURE <- file.path(PIPELINE_ROOT, "data", "env_future")

# All 5 CMIP6 GCMs sabinaNSDM/CHELSA support x all 3 SSPs x the nearest
# CMIP6 period only (2011-2040, see FUTURE_PERIODS below) = 15 scenarios.
# Kept as expand.grid() over three explicit, named vectors (not 15
# hand-typed tuples) so the exact fetch target list stays auditable from
# these three lines rather than an opaque table.
FUTURE_GCMS <- c("GFDL-ESM4", "IPSL-CM6A-LR", "MPI-ESM1-2-HR", "MRI-ESM2-0", "UKESM1-0-LL")
FUTURE_SSPS <- c("ssp126", "ssp370", "ssp585")
# Narrowed to the nearest CMIP6 period only (2011-2040) per user decision --
# sufficient for this project's purposes and a 3x reduction in fetch/
# projection cost versus all 3 periods (2011-2040/2041-2070/2071-2100).
FUTURE_PERIODS <- c("2011-2040", "2041-2070", "2071-2100")
FUTURE_SCENARIOS <- expand.grid(
  gcm = FUTURE_GCMS, ssp = FUTURE_SSPS, period = FUTURE_PERIODS,
  stringsAsFactors = FALSE
)

# Matches the file-basename-derived scenario-naming convention
# geoSABINA/database's sdms_trees.R relies on for sabinaNSDM's new.env
# (new.env[[basename(file)]] <- rast(file), names kept as-is by
# InputData.R:176-194 when new.env already has names and new.env.names is
# NULL) -- naming future outputs this way now means they slot directly
# into that same list structure later without renaming.
future_scenario_name <- function(gcm, ssp, period) {
  paste(tolower(gcm), ssp, period, sep = "_")
}

# ---- Variable selection --------------------------------------
# Correlation filter (matches sabinaNSDM's actual select_cov() Step A,
# via covsel::covsel.filteralgo()) -- runs per species as of this
# rebuild (see R/06_variable_selection.R), not pooled across all species.
# The correlation filter only removes truly redundant/collinear
# duplicate variables, a numerical necessity for GLM, not a reduction in
# "variables used." See README.md "Variable selection" section.
CORR_THRESH <- 0.7

# select_cov()'s Step B (covsel::covsel.embed(), a model-based ranking
# that hard-caps the final variable count at maxncov) is fully wired
# into R/06_variable_selection.R, exactly mirroring VarSelection.R's own
# `if(maxncov=="nocorr") skip else covsel.embed(...)` structure
# (VarSelection.R:252-260) -- but left inactive here via "nocorr", the
# package's own general default (VarSelection.R:123-124). The only place
# in either reference repo where Step B actually runs is
# geoSABINA/database's Spain-specific override (maxncov.Global=5,
# maxncov.Regional=7, sdms_trees.R:90-91) -- that is dataset-specific to
# Spain's regional/global scales, not a general-purpose default worth
# copying here. Flipping this on later (e.g. MAXNCOV <- 7) is a one-line
# config change, no code change, since the code path already exists.
MAXNCOV <- "nocorr"

# ---- Pseudo-absence / CV parameters ----------------------------
# 1,000/species (not geoSABINA's 10,000 national-scale figure) --
# see README.md "Pseudo-absence count" section for the justification
# (Barbet-Massin et al. 2012: tree-based learners prefer PA counts
# closer to presence count, not very large PA sets). This is now the
# size of the SINGLE background set generated once per species in
# 06_variable_selection.R and reused for both Step A/B selection and
# modeling (07_train_ensemble_sdm.R) -- not an independent per-stage
# draw size. See config.R's PA replicate note below and
# sabinaNSDM/R/utils.R:45-65 (biomod_format()).
PA_COUNT   <- 1000

# No PA_NB_REP constant: sabinaNSDM's PA.nb.rep=1 (GeneralModel.R:123-125)
# isn't a free hyperparameter -- it's a structural consequence of
# PA.strategy="random" drawing PA.nb.absences=nrow(background_data) from
# a background pool that IS background_data, i.e. 100% of the pool every
# time. A "replicate" of that draw would be identical, so more than one
# is meaningless once background is reused (see R/06_variable_selection.R
# and R/07_train_ensemble_sdm.R). Hardcoded as PA.nb.rep=1 directly in
# 07 rather than kept as a tunable constant here, since it isn't one.
CV_NB_REP  <- 10
TRAIN_SPLIT <- 0.8

# 0.8, sabinaNSDM's own package default (same value for NSDM.Global(),
# NSDM.Regional(), and NSDM.Covariate() -- there is no built-in
# asymmetry; geoSABINA/database's driver script sdms_trees.R explicitly
# overrides regional/covariate to 0.7, a judgment call tied to Spain's
# specific regional dataset with no independent justification for this
# project's data, so the package's own default is used instead).
AUC_DISCARD_THRESH <- 0.8

# ---- Models ------------------------------------------------
# GLM + GAM + RF (not geoSABINA's GLM+GBM+RF): better ensemble diversity
# (three distinct modeling paradigms vs. two tree-based methods), and
# matches sabinaNSDM's own package default algorithm set
# (RegionalModel.R:189 -- geoSABINA/database's sdms_trees.R overrides to
# GBM+RF+GLM for Spain specifically, with no independent justification
# for this project's data). See README.md "Modeling engine" section.
SDM_ALGORITHMS <- c("GLM", "GAM", "RF")

# "default", not "bigboss": this is biomod2's own un-tuned baseline, and
# is what both sabinaNSDM falls back to when no CustomModelOptions is
# supplied (GeneralModel.R:266) and what geoSABINA/database's actual
# Spain production runs used (sdms_trees.R never passes
# CustomModelOptions). "bigboss" is a heavier, more aggressively-tuned
# preset sized for larger datasets than this project's ~50-190
# points/species -- there is no repo or literature basis for using it
# here.
OPT_STRATEGY <- "default"

# Full sabinaNSDM default metric.eval list (GeneralModel.R:275,308),
# not just AUCroc/TSS/BOYCE -- KAPPA/ACCURACY/SR/MPA are computed for
# reporting completeness only; only AUCroc/TSS drive weighting/filtering
# in either the repo or this pipeline (see R/07_train_ensemble_sdm.R's
# algo_summary), so adding them is not a behavior change. Boyce
# specifically: threshold- and prevalence-independent (Hirzel et al.
# 2006), which matters because realized prevalence varies a lot across
# species here (tens to ~190 points).
SDM_METRICS <- c("AUCroc", "TSS", "KAPPA", "ACCURACY", "SR", "BOYCE", "MPA")

# Number of blockCV spatial folds (see R/utils.R's build_spatial_cv_table()
# and R/07_train_ensemble_sdm.R). Mirrors the k parameter in sabinaNSDM's
# own spatialCV mechanism (RegionalModel.R:19-20, built on
# blockCV::cv_spatial) -- neither sabinaNSDM's own default nor
# geoSABINA/database's production runs actually activate spatialCV, so
# there's no repo-cited k value to copy; 5 is a standard blockCV fold
# count for a k-fold-style spatial CV. CV_NB_REP/TRAIN_SPLIT below are
# kept for the random-CV fallback path (used when block construction
# fails for a species -- see 07's cv_method column).
SPATIAL_CV_K <- 5

# ---- Parallelization ------------------------------------------
# cores-1 over-committed RAM in practice: each worker holds its own copy
# of predictors_masked.tif plus biomod2's per-algorithm CV/PA model
# objects, and a worker OOM-crashing takes the whole cluster's socket
# connection down with it (run_per_species() in R/parallel_utils.R now
# recovers from that, but it's still wasted work). Half the cores is a
# safer default; override with the SDM_N_WORKERS env var on a machine
# known to have RAM to spare.
N_WORKERS <- {
  override <- Sys.getenv("SDM_N_WORKERS", unset = NA)
  if (!is.na(override)) {
    max(1, as.integer(override))
  } else {
    max(1, parallel::detectCores() %/% 2)
  }
}

# ---- Biomod2 working-folder cleanup ----------------------------
# sabinaNSDM's own behavior (GeneralModel.R's rm.biomod.folder=TRUE
# default): once all modeling/projection for a species is done, its raw
# biomod2 working folder (named after the species, e.g.
# "Dipterocarpus.alatus/", created by BIOMOD_FormatingData() in
# 07_train_ensemble_sdm.R) is deleted -- biomod2 itself never cleans this
# up on its own. This pipeline splits that work across separately-
# resumable stages (07 trains, 08 projects current, 09 projects every
# future scenario) that all read/write the same species folder -- 08 and
# 09 both call BIOMOD_EnsembleForecasting() on the saved bm_em.rds, and
# biomod2 reloads the underlying per-algorithm model files from that
# folder on disk each time (models aren't embedded in the saved object).
# So cleanup can only happen once ALL of a species' expected outputs
# (current + every future scenario, both unconditional as of this
# pipeline's current step list) already exist -- see
# R/12_cleanup_biomod_folders.R.
CLEANUP_BIOMOD_FOLDERS <- identical(Sys.getenv("SDM_CLEANUP_BIOMOD", unset = "true"), "true")


# ---- Helpers -------------------------------------------------
ensure_dir <- function(path) {
  if (!dir.exists(path)) dir.create(path, recursive = TRUE)
  invisible(path)
}
