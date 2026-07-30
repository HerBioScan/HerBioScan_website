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
DIR_ENV            <- file.path(PIPELINE_ROOT, "data", "env")
DIR_OUTPUTS         <- file.path(PIPELINE_ROOT, "outputs")

# ---- Species (proof-of-concept set) ------------------------
# Chosen for having the most real (non-fallback) GBIF coordinates
# (~140-215 points each) after tier-1 extraction. See README.md
# for the coordinate-precision analysis that motivated this list.
POC_SPECIES <- c(
  "Dipterocarpus gracilis",
  "Dipterocarpus kunstleri",
  "Dipterocarpus oblongifolius",
  "Dipterocarpus grandiflorus",
  "Dipterocarpus caudiferus"
)

# Fallback candidate if any POC species drops below MIN_POINTS_PER_SPECIES
# after QC (relevant to D. oblongifolius, which carries the one known
# lon=11.8 outlier record).
FALLBACK_SPECIES <- "Dipterocarpus crinitus"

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
CORR_THRESH <- 0.7

# Step B (embedded, model-based ranking via the covsel package -- see
# 04_variable_selection.R) caps the final predictor count. 7 matches
# geoSABINA's regional-scale cap (not their global-scale cap of 5) --
# this single, local-resolution dataset is consistently treated as
# their "regional" scale throughout this pipeline (see also
# AUC_DISCARD_THRESH below).
MAX_PREDICTORS <- 7
COVSEL_ALGORITHMS <- c("glm", "gam", "rf")

# ---- Pseudo-absence / CV parameters ----------------------------
# 1,000/species (not geoSABINA's 10,000 national-scale figure) --
# see README.md "Pseudo-absence count" section for the justification
# (Barbet-Massin et al. 2012: tree-based learners prefer PA counts
# closer to presence count, not very large PA sets).
PA_COUNT   <- 1000
PA_NB_REP  <- 3
CV_NB_REP  <- 10
TRAIN_SPLIT <- 0.8

# 0.7, matching geoSABINA's actual NSDM.Regional()/NSDM.Covariate()
# threshold (not their NSDM.Global() value of 0.8) -- consistent with
# treating this dataset as their "regional" scale throughout (see
# MAX_PREDICTORS above). geoSABINA's own driver script (sdms_trees.R)
# uses 0.8 only for the global-scale model.
AUC_DISCARD_THRESH <- 0.7

# ---- Models ------------------------------------------------
SDM_ALGORITHMS <- c("GLM", "GBM", "RF")

# ---- Helpers -------------------------------------------------
ensure_dir <- function(path) {
  if (!dir.exists(path)) dir.create(path, recursive = TRUE)
  invisible(path)
}
