# =====================================================
# 09: Project the trained ensemble onto each future-climate scenario
#     fetched by 04_fetch_future_environmental_data.R, reusing the fixed
#     current-climate cutoffs (Values/<dotname>._ensemble.csv, written by
#     08_project_current.R) rather than recomputing new thresholds per
#     scenario -- mirrors sabinaNSDM's own future-scenario projection loop
#     exactly (GeneralModel.R:372-422, master branch): per scenario,
#     subset to the species' selected variables, then
#     BIOMOD_EnsembleForecasting() with new.env = that scenario's raster,
#     binarize with the already-established calibration thresholds. Only
#     runs when FETCH_FUTURE_SCENARIOS is TRUE (SDM_FETCH_FUTURE=true).
#
#     Resumable per (species, scenario) pair -- 9 species x 15 scenarios =
#     135 combinations, skip-checked individually so a partial run/crash
#     doesn't redo finished combinations.
#
#     Output layout matches 08_project_current.R's Projections/ folder
#     exactly (same folder for current and future, per sabinaNSDM's own
#     convention -- RegionalModel.R:68-70): <dotname>.<scenario_name>.tif
#     etc. alongside <dotname>.Current.tif etc. No QA plot per scenario --
#     135 combinations is too many, and sabinaNSDM's own loop doesn't
#     produce one either, only rasters.
# =====================================================

library(biomod2)
library(terra)

thinning_log <- read.csv(THINNING_LOG_FILE, stringsAsFactors = FALSE)
target_species <- thinning_log$species[thinning_log$modelable]

project_future_one_species <- function(species) {
  # Loaded here, not at file scope -- same reasoning as every other
  # per-species worker in this pipeline: run_per_species()'s PSOCK
  # cluster gives each worker a fresh process.
  library(biomod2)
  library(terra)

  slug <- species_to_slug(species)
  dotname <- species_dotname(species)
  species_dir <- file.path(DIR_OUTPUTS, slug)
  models_dir <- file.path(species_dir, "models")
  proj_dir <- file.path(species_dir, "Projections")
  values_dir <- file.path(species_dir, "Values")
  ensure_dir(proj_dir)

  ensemble_csv <- file.path(values_dir, paste0(dotname, "._ensemble.csv"))
  if (!file.exists(ensemble_csv)) {
    log_msg("09_project_future_scenarios: skipping", species,
            "-- no current-climate ensemble summary found (run stage 08 first)")
    return(invisible(NULL))
  }
  # Fixed cutoffs from current-climate calibration, reused (not
  # recomputed) across every future scenario -- see this file's header.
  cutoffs <- read.csv(ensemble_csv, stringsAsFactors = FALSE)
  tss_cutoff <- cutoffs$tss_cutoff[1]
  roc_cutoff <- cutoffs$roc_cutoff[1]
  p10_cutoff <- cutoffs$p10_cutoff[1]

  if (!file.exists(file.path(models_dir, "bm_em.rds")) ||
      !file.exists(file.path(models_dir, "algo_weights.rds"))) {
    log_msg("09_project_future_scenarios: skipping", species, "-- no trained model found")
    return(invisible(NULL))
  }
  bm_em <- readRDS(file.path(models_dir, "bm_em.rds"))
  algo_summary <- readRDS(file.path(models_dir, "algo_weights.rds"))
  weights <- setNames(algo_summary$weight, algo_summary$algo)
  weights <- weights / sum(weights)

  # Same variable subset this species was actually trained on -- mirrors
  # Scenarios[[i]][[Selected.Variables]] in GeneralModel.R:384. Only the
  # layer names are needed here (cheap), not the current-climate raster
  # data itself.
  selected_vars <- names(rast(file.path(DIR_ENV, "selected", paste0(slug, ".tif"))))

  n_scenarios <- nrow(FUTURE_SCENARIOS)
  for (i in seq_len(n_scenarios)) {
    scenario_name <- future_scenario_name(
      FUTURE_SCENARIOS$gcm[i], FUTURE_SCENARIOS$ssp[i], FUTURE_SCENARIOS$period[i]
    )

    out_continuous <- file.path(proj_dir, paste0(dotname, ".", scenario_name, ".tif"))
    if (file.exists(out_continuous)) {
      log_msg("09_project_future_scenarios:", species, "--", scenario_name,
              "-- already projected, skipping")
      next
    }

    future_tif <- file.path(DIR_ENV_FUTURE, scenario_name, "predictors_future_full.tif")
    if (!file.exists(future_tif)) {
      log_msg("09_project_future_scenarios: skipping", species, "--", scenario_name,
              "-- future predictors not fetched (", future_tif, "not found)")
      next
    }
    future_predictors <- rast(future_tif)
    missing_vars <- setdiff(selected_vars, names(future_predictors))
    if (length(missing_vars) > 0) {
      log_msg("09_project_future_scenarios: skipping", species, "--", scenario_name,
              "-- missing selected variable(s) in future data:", paste(missing_vars, collapse = ", "))
      next
    }
    future_selected <- future_predictors[[selected_vars]]

    bm_proj_em <- tryCatch(
      BIOMOD_EnsembleForecasting(
        bm.em = bm_em,
        proj.name = scenario_name,
        new.env = future_selected,
        models.chosen = "all"
      ),
      error = function(e) {
        log_msg("09_project_future_scenarios:", species, "--", scenario_name,
                "-- projection failed:", conditionMessage(e))
        NULL
      }
    )
    if (is.null(bm_proj_em)) next

    proj_stack <- get_predictions(bm_proj_em, model.as.col = TRUE)

    # Same EMmean-anchored extraction and per-algorithm weighting as
    # 08_project_current.R -- see that file's comment for why the regex
    # must anchor on "EMmean" specifically (EMcv layers share the same
    # "_<algo>" suffix).
    algo_rasters <- list()
    for (algo in algo_summary$algo) {
      algo_layers <- proj_stack[[grepl(paste0("EMmean.*_", algo, "$"), names(proj_stack))]]
      algo_rasters[[algo]] <- mean(algo_layers, na.rm = TRUE) / 1000
    }
    weighted_stack <- rast(algo_rasters)
    ensemble_continuous <- sum(weighted_stack * weights[names(algo_rasters)])
    names(ensemble_continuous) <- "suitability"

    ensemble_uncertainty <- app(weighted_stack, fun = function(x) {
      m <- mean(x, na.rm = TRUE)
      if (is.na(m) || m == 0) return(NA_real_)
      sd(x, na.rm = TRUE) / m
    })
    names(ensemble_uncertainty) <- "cv"

    ensemble_binary_tss <- ifel(ensemble_continuous >= tss_cutoff, 1, 0)
    ensemble_binary_roc <- ifel(ensemble_continuous >= roc_cutoff, 1, 0)
    ensemble_binary_p10 <- ifel(ensemble_continuous >= p10_cutoff, 1, 0)

    writeRaster(ensemble_continuous, out_continuous, overwrite = TRUE)
    writeRaster(ensemble_binary_tss,
                file.path(proj_dir, paste0(dotname, ".", scenario_name, ".bin.TSS.tif")), overwrite = TRUE)
    writeRaster(ensemble_binary_roc,
                file.path(proj_dir, paste0(dotname, ".", scenario_name, ".bin.ROC.tif")), overwrite = TRUE)
    writeRaster(ensemble_binary_p10,
                file.path(proj_dir, paste0(dotname, ".", scenario_name, ".bin.P10.tif")), overwrite = TRUE)
    writeRaster(ensemble_uncertainty,
                file.path(proj_dir, paste0(dotname, ".", scenario_name, ".EMcv.tif")), overwrite = TRUE)

    log_msg("09_project_future_scenarios:", species, "--", scenario_name,
            "-- done (", i, "/", n_scenarios, ")")

    # Same disk-hygiene reasoning as 08_project_current.R -- terra's
    # scratch files accumulate across BIOMOD_EnsembleForecasting calls,
    # and there are 15 of these per species here versus 1 in stage 08.
    terra::tmpFiles(remove = TRUE)
    gc()
  }

  invisible(NULL)
}

invisible(run_per_species(target_species, project_future_one_species))

log_msg("09_project_future_scenarios: done.")
