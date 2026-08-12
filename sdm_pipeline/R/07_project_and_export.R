# =====================================================
# 07: Project the trained ensemble onto current climate,
#     export continuous suitability, TSS/ROC binary maps,
#     uncertainty (CV), and QA plots per species.
#
#     Resumable: if a species' required outputs already exist,
#     it is skipped -- this stage is the long-running one, and
#     terra can accumulate large scratch-file volumes during
#     projection, so being interruptible/resumable matters.
# =====================================================

library(biomod2)
library(terra)
library(dplyr)
library(ggplot2)

# Same modelable species set stage 06 trained -- see THINNING_LOG_FILE's
# `modelable` column, written by 03b_thin_coordinates.R.
thinning_log <- read.csv(THINNING_LOG_FILE, stringsAsFactors = FALSE)
target_species <- thinning_log$species[thinning_log$modelable]

export_one_species <- function(species) {
  # Defined here, not at file scope: run_per_species()'s PSOCK cluster
  # only ships the worker function itself to each fresh worker process,
  # not the rest of this file's top-level environment -- so anything
  # export_one_species() depends on beyond config.R/utils.R (already
  # re-sourced per worker) has to be self-contained inside it. Same
  # reasoning as predictors_masked further down, whose SpatRaster pointer
  # also can't cross the process boundary.
  library(biomod2)
  library(terra)
  library(dplyr)
  library(ggplot2)

  REQUIRED_EXPORT_FILES <- c(
    "suitability_continuous.tif", "suitability_binary_tss.tif",
    "suitability_binary_roc.tif", "suitability_uncertainty.tif"
  )

  summarize_existing_export <- function(species_dir) {
    csv_path <- file.path(species_dir, "evaluation_metrics.csv")
    list(evaluation_metrics = if (file.exists(csv_path)) read.csv(csv_path) else NULL)
  }

  slug <- species_to_slug(species)
  species_dir <- file.path(DIR_OUTPUTS, slug)
  models_dir <- file.path(species_dir, "models")
  qa_dir <- file.path(species_dir, "qa_plots")
  ensure_dir(qa_dir)

  already_exported <- all(file.exists(file.path(species_dir, REQUIRED_EXPORT_FILES)))
  if (already_exported) {
    log_msg("07_project_and_export:", species, "-- already exported, skipping")
    return(invisible(summarize_existing_export(species_dir)))
  }

  if (!file.exists(file.path(models_dir, "bm_mod.rds")) ||
      !file.exists(file.path(models_dir, "bm_em.rds"))) {
    log_msg("07_project_and_export: skipping", species, "-- no trained model found")
    return(invisible(NULL))
  }

  # Loaded here, not earlier: every worker that reaches this point actually
  # needs it below, unlike the two skip paths above -- this file is large
  # (hundreds of MB with real CHELSA data) and loading it unconditionally in
  # every worker regardless of whether there's anything to do was needless
  # per-worker memory pressure across a whole batch of skipped species.
  predictors_masked <- rast(file.path(DIR_ENV, "predictors_masked.tif"))

  bm_mod <- readRDS(file.path(models_dir, "bm_mod.rds"))
  bm_em <- readRDS(file.path(models_dir, "bm_em.rds"))
  algo_summary <- readRDS(file.path(models_dir, "algo_weights.rds"))

  bm_proj_em <- BIOMOD_EnsembleForecasting(
    bm.em = bm_em,
    proj.name = "current",
    new.env = predictors_masked,
    models.chosen = "all"
  )

  proj_stack <- get_predictions(bm_proj_em, model.as.col = TRUE)

  algo_rasters <- list()
  for (algo in algo_summary$algo) {
    # Must anchor on "EMmean" specifically -- both the EMmean and EMcv layers
    # share the "..._<algo>" suffix (e.g. "EMmeanByAUCroc..._GLM" and
    # "EMcvByAUCroc..._GLM" both end in "_GLM"), so a suffix-only regex
    # silently pulls in both and averages a suitability value together with
    # a coefficient-of-variation value -- a real bug caught by cross-checking
    # against an independent raster reader (rasterio) when suitable-area
    # fractions came back as exactly 0 for every species.
    algo_layers <- proj_stack[[grepl(paste0("EMmean.*_", algo, "$"), names(proj_stack))]]
    algo_rasters[[algo]] <- mean(algo_layers, na.rm = TRUE) / 1000
  }

  weights <- setNames(algo_summary$weight, algo_summary$algo)[names(algo_rasters)]
  weights <- weights / sum(weights)
  weighted_stack <- rast(algo_rasters)
  ensemble_continuous <- sum(weighted_stack * weights)
  names(ensemble_continuous) <- "suitability"

  # ---- uncertainty: coefficient of variation across the 3 per-algorithm
  # suitability rasters, mirroring geoSABINA's EMcv output ----
  ensemble_uncertainty <- app(weighted_stack, fun = function(x) {
    m <- mean(x, na.rm = TRUE)
    if (is.na(m) || m == 0) return(NA_real_)
    sd(x, na.rm = TRUE) / m
  })
  names(ensemble_uncertainty) <- "cv"

  evals <- get_evaluations(bm_mod)
  tss_cutoff <- evals %>% filter(metric.eval == "TSS") %>%
    summarise(cutoff = mean(cutoff, na.rm = TRUE) / 1000) %>% pull(cutoff)
  roc_cutoff <- evals %>% filter(metric.eval == "AUCroc") %>%
    summarise(cutoff = mean(cutoff, na.rm = TRUE) / 1000) %>% pull(cutoff)

  ensemble_binary_tss <- ifel(ensemble_continuous >= tss_cutoff, 1, 0)
  ensemble_binary_roc <- ifel(ensemble_continuous >= roc_cutoff, 1, 0)

  writeRaster(ensemble_continuous, file.path(species_dir, "suitability_continuous.tif"), overwrite = TRUE)
  writeRaster(ensemble_binary_tss, file.path(species_dir, "suitability_binary_tss.tif"), overwrite = TRUE)
  writeRaster(ensemble_binary_roc, file.path(species_dir, "suitability_binary_roc.tif"), overwrite = TRUE)
  writeRaster(ensemble_uncertainty, file.path(species_dir, "suitability_uncertainty.tif"), overwrite = TRUE)

  suitable_frac_tss <- global(ensemble_binary_tss, "sum", na.rm = TRUE)[1, 1] /
    global(!is.na(ensemble_binary_tss), "sum", na.rm = TRUE)[1, 1]
  suitable_frac_roc <- global(ensemble_binary_roc, "sum", na.rm = TRUE)[1, 1] /
    global(!is.na(ensemble_binary_roc), "sum", na.rm = TRUE)[1, 1]
  cv_vals <- values(ensemble_uncertainty, na.rm = TRUE)

  ensemble_auc <- weighted.mean(algo_summary$mean_auc_surviving, algo_summary$weight)
  ensemble_tss <- weighted.mean(algo_summary$mean_tss, algo_summary$weight)

  # ---- QA plot: occurrence points over continuous suitability ----
  occ <- read_species_csv(DIR_OCC_THINNED, species)
  cont_df <- as.data.frame(ensemble_continuous, xy = TRUE)
  names(cont_df)[3] <- "Suitability"

  p <- ggplot() +
    geom_raster(data = cont_df, aes(x = x, y = y, fill = Suitability)) +
    scale_fill_viridis_c(guide = guide_colorbar(barwidth = 0.8, barheight = 8)) +
    geom_point(data = occ, aes(x = decimalLongitude, y = decimalLatitude), color = "red", size = 1) +
    coord_quickmap() +
    labs(title = species, subtitle = "Continuous suitability (current climate) with occurrence points",
         x = "decimalLongitude", y = "decimalLatitude") +
    theme_minimal()
  ggsave(file.path(qa_dir, "occurrence_over_suitability.png"), p, width = 10, height = 8, dpi = 120)

  summary_row <- data.frame(
    species = species,
    ensemble_auc = ensemble_auc,
    ensemble_tss = ensemble_tss,
    tss_cutoff = tss_cutoff,
    roc_cutoff = roc_cutoff,
    suitable_area_fraction = suitable_frac_tss,
    suitable_area_fraction_roc = suitable_frac_roc,
    mean_cv = mean(cv_vals),
    max_cv = max(cv_vals)
  )

  log_msg("07_project_and_export:", species, "-- AUC:", round(ensemble_auc, 3),
          "TSS:", round(ensemble_tss, 3), "TSS cutoff:", round(tss_cutoff, 3),
          "ROC cutoff:", round(roc_cutoff, 3), "mean CV:", round(mean(cv_vals), 3))

  # Clear terra's accumulated scratch rasters now that this species' outputs
  # are safely written to their final paths -- BIOMOD_EnsembleForecasting's
  # per-replicate projection step (90 individual models/species) can
  # otherwise accumulate tens of GB per species across a multi-species run
  # (this caused a real disk-full crash previously).
  terra::tmpFiles(remove = TRUE)
  gc()

  summary_row
}

summary_rows <- run_per_species(target_species, export_one_species)
summary_df <- bind_rows(Filter(Negate(is.null), summary_rows))
write.csv(summary_df, file.path(DIR_OUTPUTS, "summary_metrics_all_species.csv"), row.names = FALSE)

log_msg("07_project_and_export: done. See outputs/summary_metrics_all_species.csv")
