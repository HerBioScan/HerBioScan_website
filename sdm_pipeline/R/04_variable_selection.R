# =====================================================
# 04: Two-step predictor selection, mirroring geoSABINA's actual
#     sabinaNSDM::select_cov() logic:
#       Step A: correlation filtering (|r| > 0.7 exclusion)
#       Step B: embedded, model-based ranking (GLM/GAM/RF via the
#               covsel package) capped at MAX_PREDICTORS
# =====================================================

library(terra)
library(usdm)
library(dplyr)
library(covsel)

predictors_full <- rast(file.path(DIR_ENV, "predictors_full.tif"))

target_species <- c(POC_SPECIES, FALLBACK_SPECIES)

all_pts <- bind_rows(lapply(target_species, function(sp) {
  path <- file.path(DIR_OCC_QC, paste0(species_to_slug(sp), ".csv"))
  if (!file.exists(path)) return(NULL)
  df <- read.csv(path, stringsAsFactors = FALSE)
  # Only decimalLongitude/decimalLatitude are needed downstream -- selecting
  # just those avoids bind_rows() failing on other columns (e.g. taxonID)
  # whose type read.csv infers inconsistently across separate per-species files.
  df[, c("decimalLongitude", "decimalLatitude")]
}))

pts_vect <- vect(all_pts, geom = c("decimalLongitude", "decimalLatitude"), crs = TARGET_CRS)
env_samples <- as.data.frame(terra::extract(predictors_full, pts_vect, ID = FALSE))
env_samples <- env_samples[complete.cases(env_samples), ]

log_msg("04_variable_selection: sampled", nrow(env_samples),
        "occurrence points across", ncol(env_samples), "candidate predictors")

# ---- Step A: correlation filtering (matches geoSABINA's Step A;
# covsel::covsel.filteralgo() does the same job -- vifcor, already
# working and validated, is kept as-is rather than switched) --------
vif_result <- vifcor(env_samples, th = CORR_THRESH)

excluded_corr <- vif_result@excluded
retained_after_corr <- setdiff(names(predictors_full), excluded_corr)

log_msg("04_variable_selection: Step A (correlation) excluded (|r| >", CORR_THRESH, "):",
        paste(excluded_corr, collapse = ", "))
log_msg("04_variable_selection: Step A retained", length(retained_after_corr), "predictors:",
        paste(retained_after_corr, collapse = ", "))

predictors_after_corr <- predictors_full[[retained_after_corr]]

# ---- Step B: embedded, model-based ranking via covsel, capped at
# MAX_PREDICTORS (mirrors geoSABINA's actual sabinaNSDM::select_cov()
# Step B -- GLM elastic-net + GAM + regularized RF, via the real
# `covsel` package, not a hand-rolled approximation) -----------------
if (length(retained_after_corr) <= MAX_PREDICTORS) {
  log_msg("04_variable_selection: Step B skipped -- already at or below MAX_PREDICTORS (",
          MAX_PREDICTORS, ").")
  final_vars <- retained_after_corr
  excluded_embed <- character(0)
} else {
  set.seed(42)
  n_background <- 5000
  bg_candidate_cells <- which(!is.na(values(predictors_after_corr[[1]])))
  bg_cells <- sample(bg_candidate_cells, min(n_background, length(bg_candidate_cells)))
  bg_xy <- xyFromCell(predictors_after_corr, bg_cells)
  bg_vect <- vect(bg_xy, crs = TARGET_CRS)
  bg_env <- as.data.frame(terra::extract(predictors_after_corr, bg_vect, ID = FALSE))
  bg_env <- bg_env[complete.cases(bg_env), ]

  pres_env <- as.data.frame(terra::extract(predictors_after_corr, pts_vect, ID = FALSE))
  pres_env <- pres_env[complete.cases(pres_env), ]

  covdata <- rbind(pres_env, bg_env)
  pa <- c(rep(1, nrow(pres_env)), rep(0, nrow(bg_env)))

  log_msg("04_variable_selection: Step B (embedded ranking) using", nrow(pres_env),
          "presence +", nrow(bg_env), "background points, algorithms:",
          paste(COVSEL_ALGORITHMS, collapse = "+"))

  embed_result <- covsel::covsel.embed(
    covdata = covdata,
    pa = pa,
    algorithms = COVSEL_ALGORITHMS,
    maxncov = MAX_PREDICTORS,
    nthreads = max(1, parallel::detectCores() %/% 2)
  )

  final_vars <- names(embed_result$covdata)
  excluded_embed <- setdiff(retained_after_corr, final_vars)

  log_msg("04_variable_selection: Step B dropped:", paste(excluded_embed, collapse = ", "))
}

log_msg("04_variable_selection: final", length(final_vars), "predictors:",
        paste(final_vars, collapse = ", "))

exclusions_df <- data.frame(
  variable = names(predictors_full),
  status = ifelse(
    names(predictors_full) %in% excluded_corr, "excluded_correlation",
    ifelse(names(predictors_full) %in% excluded_embed, "excluded_embedded_ranking", "retained")
  ),
  stringsAsFactors = FALSE
)
write.csv(exclusions_df, file.path(DIR_ENV, "correlation_exclusions.csv"), row.names = FALSE)

predictors_selected <- predictors_full[[final_vars]]
writeRaster(predictors_selected, file.path(DIR_ENV, "predictors_selected.tif"), overwrite = TRUE)

log_msg("04_variable_selection: done.", length(final_vars),
        "of", nlyr(predictors_full), "predictors retained -> predictors_selected.tif")
