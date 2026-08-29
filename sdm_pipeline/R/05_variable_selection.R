# =====================================================
# 05: Per-species predictor selection, mirroring geoSABINA's actual
#     sabinaNSDM::select_cov() -- called once per species inside
#     database/sdms_trees.R's per-species loop (sdms_trees.R:89-95), not
#     pooled across all species as this pipeline used to do. Runs on the
#     SE-Asia-masked full variable stack from 04_generate_background.R
#     (all candidate variables, unfiltered), matching select_cov() being
#     called at the Regional scale after the study-extent mask is
#     already applied.
#
#     Step A (covsel::covsel.filteralgo(), correlation filter) always
#     runs. Step B (covsel::covsel.embed(), a model-based ranking that
#     hard-caps the final variable count at maxncov) is fully wired in
#     here too, mirroring VarSelection.R:252-260's own
#     `if(maxncov=="nocorr") skip else covsel.embed(...)` structure --
#     but left inactive via MAXNCOV="nocorr" (config.R), the package's
#     own general default (VarSelection.R:123-124). The only place in
#     either reference repo where Step B actually runs is
#     geoSABINA/database's Spain-specific override (maxncov.Global=5,
#     maxncov.Regional=7), which is dataset-specific to Spain and not
#     being copied here. See config.R's MAXNCOV comment.
#
#     Background (size PA_COUNT) is drawn once here and persisted to
#     <slug>_background.csv, then reused by stage 06 for modeling --
#     mirroring sabinaNSDM's actual mechanism traced end-to-end through
#     live source: FormattingData.R's gen_background_pts() generates one
#     background set per species; VarSelection.R's select_cov() (Step
#     A/B, below) uses it; GeneralModel.R/utils.R's biomod_format()
#     reuses the SAME object again for BIOMOD_FormatingData(), which is
#     why the repo's PA.nb.rep=1 is a structural consequence of pool
#     reuse, not a free hyperparameter (see R/06_train_ensemble_sdm.R).
#     An earlier version of this file drew its own independent
#     background and discarded it, meaning variable selection was judged
#     against points the model never actually trained on -- fixed here.
# =====================================================

library(terra)
library(dplyr)
library(covsel)

thinning_log <- read.csv(THINNING_LOG_FILE, stringsAsFactors = FALSE)
target_species <- thinning_log$species[thinning_log$modelable]
if (!is.null(PILOT_SPECIES)) {
  target_species <- intersect(target_species, PILOT_SPECIES)
}

select_one_species <- function(species) {
  # Loaded here, not at file scope -- same reasoning as 06/07: under
  # run_per_species()'s PSOCK cluster, each worker is a fresh process.
  library(terra)
  library(dplyr)
  library(covsel)

  slug <- species_to_slug(species)
  species_dir <- file.path(DIR_OUTPUTS, slug)
  ensure_dir(species_dir)
  ensure_dir(file.path(DIR_ENV, "selected"))

  selected_tif <- file.path(DIR_ENV, "selected", paste0(slug, ".tif"))
  selected_csv <- file.path(species_dir, "selected_variables.csv")
  background_csv <- file.path(DIR_ENV, "selected", paste0(slug, "_background.csv"))
  if (file.exists(selected_tif) && file.exists(selected_csv) && file.exists(background_csv)) {
    log_msg("05_variable_selection:", species, "-- already selected, skipping")
    return(invisible(NULL))
  }

  predictors_masked <- rast(file.path(DIR_ENV, "predictors_masked.tif"))

  occ <- read_species_csv(DIR_OCC_THINNED, species)
  if (is.null(occ) || nrow(occ) < MIN_POINTS_PER_SPECIES) {
    log_msg("05_variable_selection: skipping", species, "-- insufficient thinned points")
    return(invisible(NULL))
  }
  pts_vect <- vect(occ[, c("decimalLongitude", "decimalLatitude")], crs = TARGET_CRS)

  # Deterministic per-species seed derived from the slug's character
  # codes (not a species-list index) -- this worker function has to be
  # self-contained under run_per_species()'s PSOCK cluster, so it can't
  # rely on target_species's ordering in the calling process.
  set.seed(42 + sum(utf8ToInt(slug)))
  bg_candidate_cells <- which(!is.na(values(predictors_masked[[1]])))
  bg_cells <- sample(bg_candidate_cells, min(PA_COUNT, length(bg_candidate_cells)))
  bg_xy <- xyFromCell(predictors_masked, bg_cells)
  bg_vect <- vect(bg_xy, crs = TARGET_CRS)
  bg_env_raw <- as.data.frame(terra::extract(predictors_masked, bg_vect, ID = FALSE))
  # bg_xy must be filtered by the SAME complete.cases() mask as bg_env --
  # previously bg_xy stayed at its full, unfiltered draw size while only
  # bg_env dropped NA rows, which didn't matter when bg_xy was never
  # reused elsewhere. Now that bg_xy is persisted below for stage 06 to
  # reuse as the model's actual PA points, the two must line up exactly:
  # the model has to train on precisely the points variable selection
  # ran on, not a superset that includes NA-predictor cells.
  bg_keep <- complete.cases(bg_env_raw)
  bg_env <- bg_env_raw[bg_keep, ]
  bg_xy <- setNames(as.data.frame(bg_xy)[bg_keep, ], c("decimalLongitude", "decimalLatitude"))

  pres_env <- as.data.frame(terra::extract(predictors_masked, pts_vect, ID = FALSE))
  pres_env <- pres_env[complete.cases(pres_env), ]

  covdata_full <- rbind(pres_env, bg_env)
  pa_full <- c(rep(1, nrow(pres_env)), rep(0, nrow(bg_env)))

  # ---- Step A: correlation filter (always runs) ----
  covdata_filtered <- covsel::covsel.filteralgo(covdata = covdata_full, pa = pa_full, corcut = CORR_THRESH)
  excluded_corr <- setdiff(names(predictors_masked), names(covdata_filtered))

  # ---- Step B: embedded model-based ranking (inactive unless
  # MAXNCOV != "nocorr" -- see config.R) ----
  if (identical(MAXNCOV, "nocorr")) {
    final_vars <- names(covdata_filtered)
    excluded_embed <- character(0)
  } else {
    # covsel::covsel.embed() expects lowercase algorithm names (its own
    # convention, VarSelection.R:126) -- distinct from SDM_ALGORITHMS'
    # uppercase biomod2 model names used in stage 06.
    covdata_embed <- covsel::covsel.embed(
      covdata = covdata_filtered, pa = pa_full,
      algorithms = tolower(SDM_ALGORITHMS), maxncov = MAXNCOV,
      nthreads = max(1, parallel::detectCores() %/% 2)
    )
    final_vars <- labels(covdata_embed$covdata)[[2]]
    excluded_embed <- setdiff(names(covdata_filtered), final_vars)
  }

  exclusions_df <- data.frame(
    variable = names(predictors_masked),
    status = case_when(
      names(predictors_masked) %in% excluded_corr ~ "excluded_correlation",
      names(predictors_masked) %in% excluded_embed ~ "excluded_embed",
      TRUE ~ "retained"
    ),
    stringsAsFactors = FALSE
  )
  write.csv(exclusions_df, selected_csv, row.names = FALSE)

  # Persisted for stage 06 to reuse as-is (same points, same PA.nb.rep=1
  # reasoning as sabinaNSDM's own biomod_format() -- see this file's
  # header and R/06_train_ensemble_sdm.R).
  write.csv(bg_xy, background_csv, row.names = FALSE)

  predictors_selected <- predictors_masked[[final_vars]]
  writeRaster(predictors_selected, selected_tif, overwrite = TRUE)

  log_msg("05_variable_selection:", species, "--", length(final_vars),
          "of", nlyr(predictors_masked), "predictors retained,",
          nrow(bg_xy), "background points persisted for stage 06")

  invisible(NULL)
}

invisible(run_per_species(target_species, select_one_species))

log_msg("05_variable_selection: done.")
