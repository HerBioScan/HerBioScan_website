# =====================================================
# 09: Project the trained ensemble onto each future-climate scenario
#     fetched by 04_fetch_future_environmental_data.R, reusing the fixed
#     current-climate cutoffs (Values/<dotname>._ensemble.csv, written by
#     08_project_current.R) rather than recomputing new thresholds per
#     scenario -- mirrors sabinaNSDM's own future-scenario projection loop
#     exactly (GeneralModel.R:372-422, master branch): per scenario,
#     subset to the species' selected variables, then
#     BIOMOD_EnsembleForecasting() with new.env = that scenario's raster,
#     binarize with the already-established calibration thresholds.
#     Unconditional in run_pipeline.R's step list, same as every other
#     stage -- not gated behind an opt-in flag.
#
#     Parallelized per (species, scenario) pair directly via run_parallel()
#     (R/parallel_utils.R), not per-species -- 9 species x 15 scenarios =
#     135 independent tasks. An earlier version of this file parallelized
#     per-species (run_per_species()), with each worker looping all 15
#     scenarios sequentially inside one call; that capped useful
#     concurrency at 9 no matter how many workers were configured, and
#     made whichever species took longest per scenario the bottleneck for
#     the entire stage (observed 2026-09-06: most of a 10-worker pool sat
#     idle while 8 species were still on their first scenario after 2.5h).
#     Flattening means any worker can pick up any remaining combination,
#     re-reading each task's bm_em.rds/algo_weights.rds/selected-variables
#     freshly instead of once per species -- negligible next to each
#     scenario's ~hour-plus BIOMOD_EnsembleForecasting cost.
#
#     Resumable per (species, scenario) pair -- skip-checked individually
#     so a partial run/crash doesn't redo finished combinations.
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

project_future_one_combo <- function(task) {
  # Loaded here, not at file scope -- same reasoning as every other
  # per-task worker in this pipeline: run_parallel()'s PSOCK cluster
  # gives each worker a fresh process.
  library(biomod2)
  library(terra)

  # Same GDAL-cache-bounding fix as 08_project_current.R's per-species
  # worker (2026-09-05): this stage calls BIOMOD_EnsembleForecasting(),
  # whose expensive internal step (get_kept_models(bm.em), every
  # underlying model in the whole bm_em) ignores models.chosen entirely,
  # so the same unbounded-GDAL-cache OOM risk applies here.
  Sys.setenv(GDAL_CACHEMAX = "512")
  terra::terraOptions(memfrac = 0.2, todisk = TRUE)

  species <- task$species
  slug <- species_to_slug(species)
  dotname <- species_dotname(species)
  species_dir <- file.path(DIR_OUTPUTS, slug)
  models_dir <- file.path(species_dir, "models")
  proj_dir <- file.path(species_dir, "Projections")
  values_dir <- file.path(species_dir, "Values")
  ensure_dir(proj_dir)

  scenario_name <- future_scenario_name(task$gcm, task$ssp, task$period)

  out_continuous <- file.path(proj_dir, paste0(dotname, ".", scenario_name, ".tif"))
  if (file.exists(out_continuous)) {
    log_msg("09_project_future_scenarios:", species, "--", scenario_name,
            "-- already projected, skipping")
    return(invisible(NULL))
  }

  ensemble_csv <- file.path(values_dir, paste0(dotname, "._ensemble.csv"))
  if (!file.exists(ensemble_csv)) {
    log_msg("09_project_future_scenarios: skipping", species, "--", scenario_name,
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
    log_msg("09_project_future_scenarios: skipping", species, "--", scenario_name,
            "-- no trained model found")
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

  future_tif <- file.path(DIR_ENV_FUTURE, scenario_name, "predictors_future_full.tif")
  if (!file.exists(future_tif)) {
    log_msg("09_project_future_scenarios: skipping", species, "--", scenario_name,
            "-- future predictors not fetched (", future_tif, "not found)")
    return(invisible(NULL))
  }
  future_predictors <- rast(future_tif)
  missing_vars <- setdiff(selected_vars, names(future_predictors))
  if (length(missing_vars) > 0) {
    log_msg("09_project_future_scenarios: skipping", species, "--", scenario_name,
            "-- missing selected variable(s) in future data:", paste(missing_vars, collapse = ", "))
    return(invisible(NULL))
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
  if (is.null(bm_proj_em)) return(invisible(NULL))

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

  log_msg("09_project_future_scenarios:", species, "--", scenario_name, "-- done")

  # Same disk-hygiene reasoning as 08_project_current.R -- terra's scratch
  # files accumulate across BIOMOD_EnsembleForecasting calls.
  terra::tmpFiles(remove = TRUE)
  gc()

  invisible(NULL)
}

tasks <- list()
for (species in target_species) {
  for (i in seq_len(nrow(FUTURE_SCENARIOS))) {
    tasks[[length(tasks) + 1]] <- list(
      species = species,
      gcm = FUTURE_SCENARIOS$gcm[i],
      ssp = FUTURE_SCENARIOS$ssp[i],
      period = FUTURE_SCENARIOS$period[i]
    )
  }
}

task_label <- function(task) {
  paste(task$species, "--", future_scenario_name(task$gcm, task$ssp, task$period))
}

invisible(run_parallel(tasks, project_future_one_combo,
                        stage_name = "09_project_future_scenarios", task_label = task_label))

log_msg("09_project_future_scenarios: done --", length(tasks), "(species, scenario) combinations processed",
        "(see individual entries above for any skipped due to missing data or fetch failure).")
