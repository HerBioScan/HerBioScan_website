# =====================================================
# CONFIG: shared constants for the Dipterocarpus SDM pipeline
# =====================================================
# Single source of truth for species list, study extent, CRS,
# pseudo-absence/CV parameters, and file paths. Every script
# in R/ sources this file first.

# ---- Paths -------------------------------------------------
PIPELINE_ROOT <- normalizePath(getwd())

OCCURRENCE_FILE <- normalizePath(file.path(
  PIPELINE_ROOT, "..", "create_mock_data",
  "0068426-260226173443078", "occurrence.txt"
), mustWork = FALSE)

DIR_OCC_EXTRACTED <- file.path(PIPELINE_ROOT, "data", "occurrence_extracted")
DIR_OCC_QC        <- file.path(PIPELINE_ROOT, "data", "occurrence_qc")
DIR_OCC_THINNED   <- file.path(PIPELINE_ROOT, "data", "occurrence_thinned")
DIR_ENV            <- file.path(PIPELINE_ROOT, "data", "env")
DIR_OUTPUTS         <- file.path(PIPELINE_ROOT, "outputs")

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

# ---- Variable selection --------------------------------------
# Correlation filter only (matches geoSABINA's actual sabinaNSDM::
# select_cov() Step A, via covsel::covsel.filteralgo()). There is
# deliberately no predictor-count cap (that package's Step B) --
# per instruction to use all available environmental variables for
# training. The correlation filter still runs: it only removes truly
# redundant/collinear duplicate variables, a numerical necessity for
# GLM, not a reduction in "variables used." See README.md "Variable
# selection" section.
CORR_THRESH <- 0.7

# ---- Pseudo-absence / CV parameters ----------------------------
# 1,000/species (not geoSABINA's 10,000 national-scale figure) --
# see README.md "Pseudo-absence count" section for the justification
# (Barbet-Massin et al. 2012: tree-based learners prefer PA counts
# closer to presence count, not very large PA sets).
PA_COUNT   <- 1000
PA_NB_REP  <- 3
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
# GLM + GAM + RF (not geoSABINA's GLM+GBM+RF): more robust to biomod2's
# un-tuned "bigboss" default hyperparameters at this sample size, and
# better ensemble diversity (three distinct modeling paradigms vs. two
# tree-based methods). See README.md "Modeling engine" section.
SDM_ALGORITHMS <- c("GLM", "GAM", "RF")

# ---- Parallelization ------------------------------------------
# One core held back for the OS/interactive session, since this typically
# runs on a shared/interactively-logged-in lab machine, not a dedicated
# batch node.
N_WORKERS <- max(1, parallel::detectCores() - 1)

# ---- Helpers -------------------------------------------------
ensure_dir <- function(path) {
  if (!dir.exists(path)) dir.create(path, recursive = TRUE)
  invisible(path)
}
