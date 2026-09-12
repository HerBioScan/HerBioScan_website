# =====================================================
# 08: Project the trained ensemble onto current climate,
#     export continuous suitability, TSS/ROC/P10 binary maps,
#     uncertainty (95th-percentile CV), and QA plots per species.
#
#     Resumable: if a species' required outputs already exist,
#     it is skipped -- this stage is the long-running one, and
#     terra can accumulate large scratch-file volumes during
#     projection, so being interruptible/resumable matters.
#
#     Loads each species' own predictor subset from
#     06_variable_selection.R (data/env/selected/<slug>.tif), matching
#     what that species was actually trained on in stage 07.
#
#     Output layout mirrors geoSABINA/sabinaNSDM's own convention
#     (RegionalModel.R:68-70, master branch), adapted for this pipeline's
#     single-scale design (no Global/Regional split, so no extra scale
#     folder layer): outputs/<slug>/Projections/ holds the rasters,
#     outputs/<slug>/Values/ holds the per-species CSVs, both named with
#     the species' dot-form name (species_dotname(), R/utils.R) followed
#     by a suffix, e.g. Dipterocarpus.alatus.Current.tif,
#     Dipterocarpus.alatus._ensemble.csv.
# =====================================================

library(biomod2)
library(terra)
library(dplyr)
library(ggplot2)

# Same modelable species set stage 07 trained -- see THINNING_LOG_FILE's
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

  # GDAL's own block cache is C-level memory outside R's garbage collector --
  # gc() and terra::tmpFiles(remove=TRUE) (used per-algorithm below) can't
  # touch it. Confirmed (2026-09-05 PC12 testing) that even the per-algorithm
  # split (below) still spiked system memory to 85%+ projecting just 1-2 of
  # one algorithm's ~10 replicate models over the full study-extent raster
  # (42.9M cells) -- far past terra's own stated memfrac=0.5/memmax=16GB
  # self-limit (terraOptions()), pointing at something outside terra's own
  # accounting. Bounding GDAL's cache explicitly is a cheap thing to rule
  # in/out before a heavier fix (spatial-tiled prediction, mirroring 03's
  # CHELSA tiling). Set here (inside the worker function), not at file
  # scope, since run_per_species()'s PSOCK cluster never runs this file's
  # top-level code in worker processes -- same reasoning as the library()
  # calls just above.
  Sys.setenv(GDAL_CACHEMAX = "512")
  terra::terraOptions(memfrac = 0.2, todisk = TRUE)

  slug <- species_to_slug(species)
  dotname <- species_dotname(species)
  species_dir <- file.path(DIR_OUTPUTS, slug)
  models_dir <- file.path(species_dir, "models")
  proj_dir <- file.path(species_dir, "Projections")
  values_dir <- file.path(species_dir, "Values")
  qa_dir <- file.path(species_dir, "qa_plots")
  ensure_dir(proj_dir)
  ensure_dir(values_dir)
  ensure_dir(qa_dir)

  # <dotname>._ensemble.csv (this species' single-row species-level
  # ensemble metrics, written below alongside the rasters) is included
  # here so a species is only treated as "already exported" once that row
  # exists too -- an earlier version of this check omitted it and instead
  # re-read the per-*algorithm* _replica.csv (species/algo/weight rows) as
  # a stand-in on skip, wrapped in an extra list layer. That produced a
  # shape bind_rows() can't flatten to match the fresh-computed
  # summary_row (confirmed empirically: species/cv_method/ensemble_auc/...
  # all came back NA for skipped species, with the real values buried
  # under nonsense column names) -- a real bug, not just a cosmetic
  # mismatch, that silently corrupted summary_metrics_all_species.csv for
  # every already-exported species. summarize_existing_export() now reads
  # back the exact row summary_row wrote, unwrapped.
  REQUIRED_EXPORT_FILES <- file.path("Projections", paste0(dotname, c(
    ".Current.tif", ".bin.TSS.tif", ".bin.ROC.tif", ".bin.P10.tif", ".EMcv.tif"
  )))
  ensemble_csv <- file.path(values_dir, paste0(dotname, "._ensemble.csv"))

  summarize_existing_export <- function() {
    if (file.exists(ensemble_csv)) read.csv(ensemble_csv, stringsAsFactors = FALSE) else NULL
  }

  already_exported <- all(file.exists(file.path(species_dir, REQUIRED_EXPORT_FILES))) &&
    file.exists(ensemble_csv)
  if (already_exported) {
    log_msg("08_project_current:", species, "-- already exported, skipping")
    return(invisible(summarize_existing_export()))
  }

  if (!file.exists(file.path(models_dir, "bm_mod.rds")) ||
      !file.exists(file.path(models_dir, "bm_em.rds"))) {
    log_msg("08_project_current: skipping", species, "-- no trained model found")
    return(invisible(NULL))
  }

  # Loaded here, not earlier: every worker that reaches this point actually
  # needs it below, unlike the two skip paths above -- this file is large
  # (hundreds of MB with real CHELSA data) and loading it unconditionally in
  # every worker regardless of whether there's anything to do was needless
  # per-worker memory pressure across a whole batch of skipped species.
  predictors_selected <- rast(file.path(DIR_ENV, "selected", paste0(slug, ".tif")))

  bm_mod <- readRDS(file.path(models_dir, "bm_mod.rds"))
  bm_em <- readRDS(file.path(models_dir, "bm_em.rds"))
  algo_summary <- readRDS(file.path(models_dir, "algo_weights.rds"))

  # A single BIOMOD_EnsembleForecasting(models.chosen="all") call, not a
  # per-algorithm loop -- a per-algorithm split was tried (2026-09-05 PC12
  # testing) on the theory that restricting models.chosen would make
  # biomod2 only re-project that one algorithm's underlying single-CV-rep
  # models, but reading BIOMOD_EnsembleForecasting's actual source
  # disproved that: it always internally computes
  # `models.needed <- get_kept_models(bm.em)` (every underlying model in
  # the WHOLE bm_em, ignoring the models.chosen argument entirely for that
  # step) and runs BIOMOD_Projection() against all of them before
  # models.chosen ever filters anything -- models.chosen only selects which
  # of the already-computed final outputs get returned. Calling it 3x
  # (once per algorithm) therefore just redid that full expensive
  # projection step 3 times for no memory benefit (confirmed live: GLM's
  # RUN1-5 replaying a second and third time for the same species) --
  # reverted back to one call.
  #
  # The actual fix for the OOM risk is the GDAL_CACHEMAX + terraOptions()
  # call above, not how many BIOMOD_EnsembleForecasting calls this makes.
  bm_proj_em <- BIOMOD_EnsembleForecasting(
    bm.em = bm_em,
    proj.name = "current",
    new.env = predictors_selected,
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

  # P10 (10th-percentile training presence) threshold: the suitability
  # value below which the lowest 10% of this species' own occurrence
  # points fall. More robust to occurrence-coordinate outliers/noise than
  # a max-TSS-style cutoff -- relevant here since herbarium coordinates
  # for tropical trees are more error-prone than curated survey data.
  # Computed alongside, not instead of, the TSS/ROC cutoffs above so the
  # sensitivity of the suitable-area estimate to threshold choice stays
  # visible rather than committing to one silently.
  occ <- read_species_csv(DIR_OCC_THINNED, species)
  presence_suitability <- terra::extract(
    ensemble_continuous, occ[, c("decimalLongitude", "decimalLatitude")]
  )[, 2]
  p10_cutoff <- quantile(presence_suitability, 0.10, na.rm = TRUE)

  ensemble_binary_tss <- ifel(ensemble_continuous >= tss_cutoff, 1, 0)
  ensemble_binary_roc <- ifel(ensemble_continuous >= roc_cutoff, 1, 0)
  ensemble_binary_p10 <- ifel(ensemble_continuous >= p10_cutoff, 1, 0)

  writeRaster(ensemble_continuous, file.path(proj_dir, paste0(dotname, ".Current.tif")), overwrite = TRUE)
  writeRaster(ensemble_binary_tss, file.path(proj_dir, paste0(dotname, ".bin.TSS.tif")), overwrite = TRUE)
  writeRaster(ensemble_binary_roc, file.path(proj_dir, paste0(dotname, ".bin.ROC.tif")), overwrite = TRUE)
  writeRaster(ensemble_binary_p10, file.path(proj_dir, paste0(dotname, ".bin.P10.tif")), overwrite = TRUE)
  writeRaster(ensemble_uncertainty, file.path(proj_dir, paste0(dotname, ".EMcv.tif")), overwrite = TRUE)

  suitable_frac_tss <- global(ensemble_binary_tss, "sum", na.rm = TRUE)[1, 1] /
    global(!is.na(ensemble_binary_tss), "sum", na.rm = TRUE)[1, 1]
  suitable_frac_roc <- global(ensemble_binary_roc, "sum", na.rm = TRUE)[1, 1] /
    global(!is.na(ensemble_binary_roc), "sum", na.rm = TRUE)[1, 1]
  suitable_frac_p10 <- global(ensemble_binary_p10, "sum", na.rm = TRUE)[1, 1] /
    global(!is.na(ensemble_binary_p10), "sum", na.rm = TRUE)[1, 1]
  cv_vals <- values(ensemble_uncertainty, na.rm = TRUE)

  ensemble_auc <- weighted.mean(algo_summary$mean_auc_surviving, algo_summary$weight)
  ensemble_tss <- weighted.mean(algo_summary$mean_tss, algo_summary$weight)

  # Per-algo BOYCE, weighted the same way as AUC/TSS above, mirrors
  # SDM_METRICS now including BOYCE (config.R) in both BIOMOD_Modeling()
  # and BIOMOD_EnsembleModeling() (07_train_ensemble_sdm.R).
  boyce_summary <- evals %>% filter(metric.eval == "BOYCE") %>%
    group_by(algo) %>% summarise(mean_boyce = mean(validation, na.rm = TRUE), .groups = "drop")
  boyce_weights <- algo_summary$weight[match(boyce_summary$algo, algo_summary$algo)]
  ensemble_boyce <- weighted.mean(boyce_summary$mean_boyce, boyce_weights)

  # ---- QA plot: occurrence points over continuous suitability ----
  # (occ already loaded above for the P10 threshold calculation)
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
    cv_method = algo_summary$cv_method[1],
    ensemble_auc = ensemble_auc,
    ensemble_tss = ensemble_tss,
    ensemble_boyce = ensemble_boyce,
    tss_cutoff = tss_cutoff,
    roc_cutoff = roc_cutoff,
    p10_cutoff = p10_cutoff,
    suitable_area_fraction = suitable_frac_tss,
    suitable_area_fraction_roc = suitable_frac_roc,
    suitable_area_fraction_p10 = suitable_frac_p10,
    # max_cv used to be reported here, but for a 3-algorithm ensemble
    # it's mathematically degenerate -- sd/mean for values {0,0,v} is
    # always exactly sqrt(3) (~1.7320508) regardless of v, so max_cv pins
    # to that constant whenever ANY pixel has two of three algorithms
    # predicting exactly 0 suitability, which happens for essentially
    # every species at the edge of its predicted range (confirmed
    # empirically: every one of the 9 species in the pre-rebuild
    # run_2/outputs/summary_metrics_all_species.csv has max_cv ==
    # 1.73205077648163 with zero variation). A percentile replacement
    # (cv_p95) was considered and dropped, not just switched to, since no
    # literature supports percentile-summarizing ensemble uncertainty and
    # sabinaNSDM itself never reduces its own EMcv output to a single
    # per-species number (GeneralModel.R:342) -- it exports the raw
    # raster only, same as <dotname>.EMcv.tif here. mean_cv is kept as a
    # plain descriptive statistic; do not reintroduce max(cv_vals) or add
    # a percentile column here -- see the design doc's Implementation
    # Notes section for the full reasoning.
    mean_cv = mean(cv_vals)
  )

  # Persisted so a future run's skip-path (summarize_existing_export(),
  # above) can read back this exact row instead of re-deriving it from a
  # differently-shaped file -- see that function's header comment. Also
  # read back by 09_project_future_scenarios.R for the fixed
  # current-climate cutoffs, reused (not recomputed) across future
  # scenarios -- mirrors sabinaNSDM's own GeneralModel.R:372-422.
  write.csv(summary_row, ensemble_csv, row.names = FALSE)

  log_msg("08_project_current:", species, "-- AUC:", round(ensemble_auc, 3),
          "TSS:", round(ensemble_tss, 3), "TSS cutoff:", round(tss_cutoff, 3),
          "ROC cutoff:", round(roc_cutoff, 3), "P10 cutoff:", round(p10_cutoff, 3),
          "mean CV:", round(mean(cv_vals), 3), "cv_method:", algo_summary$cv_method[1])

  # Clear terra's accumulated scratch rasters now that this species' outputs
  # are safely written to their final paths -- BIOMOD_EnsembleForecasting's
  # per-replicate projection step (90 individual models/species) can
  # otherwise accumulate tens of GB per species across a multi-species run
  # (this caused a real disk-full crash previously).
  terra::tmpFiles(remove = TRUE)
  gc()

  summary_row
}

summary_rows <- run_per_species(target_species, export_one_species, stage_name = "08_project_current")
summary_df <- bind_rows(Filter(Negate(is.null), summary_rows))
write.csv(summary_df, file.path(DIR_OUTPUTS, "summary_metrics_all_species.csv"), row.names = FALSE)

log_msg("08_project_current: done. See outputs/summary_metrics_all_species.csv")
