# =====================================================
# 04: Predictor selection via correlation filtering, mirroring
#     geoSABINA's actual sabinaNSDM::select_cov() Step A --
#     covsel::covsel.filteralgo(), run on presence+background combined
#     data (matching how the real function is actually called, not
#     presence-only).
#
#     Step B (embedded, model-based ranking capped at a fixed predictor
#     count) has been deliberately removed: per instruction, all
#     available environmental variables should be used for training.
#     Step A still runs -- it only removes truly redundant/collinear
#     duplicate variables (a numerical necessity for GLM), which isn't
#     "not using" variables, just not double-counting near-identical
#     ones.
# =====================================================

library(terra)
library(dplyr)
library(covsel)

predictors_full <- rast(file.path(DIR_ENV, "predictors_full.tif"))

thinning_log <- read.csv(THINNING_LOG_FILE, stringsAsFactors = FALSE)
target_species <- thinning_log$species[thinning_log$modelable]

all_pts <- bind_rows(lapply(target_species, function(sp) {
  path <- file.path(DIR_OCC_THINNED, paste0(species_to_slug(sp), ".csv"))
  if (!file.exists(path)) return(NULL)
  df <- read.csv(path, stringsAsFactors = FALSE)
  # Only decimalLongitude/decimalLatitude are needed downstream -- selecting
  # just those avoids bind_rows() failing on other columns (e.g. taxonID)
  # whose type read.csv infers inconsistently across separate per-species files.
  df[, c("decimalLongitude", "decimalLatitude")]
}))

pts_vect <- vect(all_pts, geom = c("decimalLongitude", "decimalLatitude"), crs = TARGET_CRS)

# ---- Background sample, generated once, shared for correlation
# filtering (matches the real select_cov(), which is called with
# presence+background combined, not presence-only) --------------------
set.seed(42)
n_background <- 5000
bg_candidate_cells <- which(!is.na(values(predictors_full[[1]])))
bg_cells <- sample(bg_candidate_cells, min(n_background, length(bg_candidate_cells)))
bg_xy <- xyFromCell(predictors_full, bg_cells)
bg_vect <- vect(bg_xy, crs = TARGET_CRS)
bg_env <- as.data.frame(terra::extract(predictors_full, bg_vect, ID = FALSE))
bg_env <- bg_env[complete.cases(bg_env), ]

pres_env <- as.data.frame(terra::extract(predictors_full, pts_vect, ID = FALSE))
pres_env <- pres_env[complete.cases(pres_env), ]

covdata_full <- rbind(pres_env, bg_env)
pa_full <- c(rep(1, nrow(pres_env)), rep(0, nrow(bg_env)))

log_msg("04_variable_selection:", nrow(pres_env), "presence +", nrow(bg_env),
        "background points across", ncol(covdata_full), "candidate predictors")

# ---- Correlation filtering: real covsel::covsel.filteralgo() call --
# matches geoSABINA's actual select_cov() exactly ---------------------
covdata_filtered <- covsel::covsel.filteralgo(covdata = covdata_full, pa = pa_full, corcut = CORR_THRESH)

final_vars <- names(covdata_filtered)
excluded_corr <- setdiff(names(predictors_full), final_vars)

log_msg("04_variable_selection: excluded (|r| >", CORR_THRESH, "):",
        paste(excluded_corr, collapse = ", "))
log_msg("04_variable_selection: final", length(final_vars), "predictors (no cap):",
        paste(final_vars, collapse = ", "))

exclusions_df <- data.frame(
  variable = names(predictors_full),
  status = ifelse(names(predictors_full) %in% excluded_corr, "excluded_correlation", "retained"),
  stringsAsFactors = FALSE
)
write.csv(exclusions_df, file.path(DIR_ENV, "correlation_exclusions.csv"), row.names = FALSE)

predictors_selected <- predictors_full[[final_vars]]
writeRaster(predictors_selected, file.path(DIR_ENV, "predictors_selected.tif"), overwrite = TRUE)

log_msg("04_variable_selection: done.", length(final_vars),
        "of", nlyr(predictors_full), "predictors retained -> predictors_selected.tif")
