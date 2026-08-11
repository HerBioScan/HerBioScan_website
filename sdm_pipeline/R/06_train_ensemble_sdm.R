# =====================================================
# 06: Train the ensemble SDM (GLM + GBM + RF) per species via
#     biomod2, using AUC-weighted combination (computed by hand
#     from surviving-replicate AUCs, more faithful to the
#     geoSABINA paper's stated method than sabinaNSDM's own
#     current flat-pooled ensembling -- see README).
#
#     NOTE: biomod2 4.3.4.6's evaluation metric name is
#     "AUCroc", not "ROC" (a real cross-version API break hit
#     during development -- do not revert this).
# =====================================================

library(biomod2)
library(terra)
library(dplyr)

# Every species that cleared MIN_POINTS_PER_SPECIES after spatial
# thinning (see THINNING_LOG_FILE's `modelable` column, written by
# 03b_thin_coordinates.R) is trained -- there is no fixed species list
# or fallback swap; species without enough data are simply absent here.
thinning_log <- read.csv(THINNING_LOG_FILE, stringsAsFactors = FALSE)
target_species <- thinning_log$species[thinning_log$modelable]

train_one_species <- function(species) {
  slug <- species_to_slug(species)
  species_dir <- file.path(DIR_OUTPUTS, slug)
  models_dir <- file.path(species_dir, "models")
  ensure_dir(models_dir)

  # Resumable, same convention as 07_project_and_export.R: if a worker
  # crashes (e.g. OOM) mid-batch, run_per_species() retries the whole
  # remaining species list against a fresh cluster -- checked before
  # predictors_masked is loaded below so a retry doesn't pay that (large,
  # memory-heavy) load again for species that already finished.
  required_train_files <- c(
    file.path(models_dir, "bm_mod.rds"), file.path(models_dir, "bm_em.rds"),
    file.path(species_dir, "evaluation_metrics.csv"),
    file.path(species_dir, "variable_importance.csv")
  )
  if (all(file.exists(required_train_files))) {
    log_msg("06_train_ensemble_sdm:", species, "-- already trained, skipping")
    return(invisible(NULL))
  }

  # Loaded here, not at file scope: under run_per_species()'s PSOCK
  # cluster, each worker is a fresh process, and a SpatRaster's C++
  # pointer doesn't survive being captured from the parent process.
  library(biomod2)
  library(terra)
  library(dplyr)
  predictors_masked <- rast(file.path(DIR_ENV, "predictors_masked.tif"))

  occ <- read_species_csv(DIR_OCC_THINNED, species)
  if (is.null(occ) || nrow(occ) < MIN_POINTS_PER_SPECIES) {
    log_msg("06_train_ensemble_sdm: skipping", species, "-- insufficient thinned points")
    return(invisible(NULL))
  }

  resp_xy <- occ[, c("decimalLongitude", "decimalLatitude")]
  resp_var <- rep(1, nrow(occ))

  bm_data <- BIOMOD_FormatingData(
    resp.var = resp_var,
    resp.xy = resp_xy,
    resp.name = species_epithet(slug),
    expl.var = predictors_masked,
    PA.nb.rep = PA_NB_REP,
    PA.nb.absences = PA_COUNT,
    PA.strategy = "random"
  )

  bm_mod <- BIOMOD_Modeling(
    bm.format = bm_data,
    modeling.id = "sdm",
    models = SDM_ALGORITHMS,
    OPT.strategy = "bigboss",
    CV.strategy = "random",
    CV.nb.rep = CV_NB_REP,
    CV.perc = TRAIN_SPLIT,
    metric.eval = c("AUCroc", "TSS"),
    var.import = 3,
    seed.val = 42
  )

  saveRDS(bm_mod, file.path(models_dir, "bm_mod.rds"))

  evals <- get_evaluations(bm_mod)

  # NOTE: `validation` (the AUC/TSS score itself) is already on a natural
  # 0-1 (AUC) / -1..1 (TSS) scale in this biomod2 version -- no /1000
  # rescaling needed here. Only `cutoff` (a raw prediction-space threshold,
  # since biomod2 stores predictions as 0-1000 integers internally) needs
  # that conversion -- see 07_project_and_export.R.
  algo_summary <- evals %>%
    filter(metric.eval == "AUCroc") %>%
    group_by(algo) %>%
    summarise(
      n_replicates = n(),
      n_surviving = sum(validation >= AUC_DISCARD_THRESH, na.rm = TRUE),
      mean_auc_surviving = mean(validation[validation >= AUC_DISCARD_THRESH], na.rm = TRUE),
      mean_auc_all = mean(validation, na.rm = TRUE),
      .groups = "drop"
    )

  tss_summary <- evals %>%
    filter(metric.eval == "TSS") %>%
    group_by(algo) %>%
    summarise(mean_tss = mean(validation, na.rm = TRUE), .groups = "drop")

  algo_summary <- algo_summary %>%
    left_join(tss_summary, by = "algo") %>%
    mutate(auc_for_weight = mean_auc_surviving,
           weight = auc_for_weight / sum(auc_for_weight))

  write.csv(algo_summary, file.path(DIR_OUTPUTS, slug, "evaluation_metrics.csv"), row.names = FALSE)
  saveRDS(algo_summary, file.path(models_dir, "algo_weights.rds"))

  var_imp <- get_variables_importance(bm_mod) %>%
    group_by(expl.var) %>%
    summarise(mean_importance = mean(var.imp, na.rm = TRUE), .groups = "drop") %>%
    arrange(desc(mean_importance))
  write.csv(var_imp, file.path(DIR_OUTPUTS, slug, "variable_importance.csv"), row.names = FALSE)

  bm_em <- BIOMOD_EnsembleModeling(
    bm.mod = bm_mod,
    models.chosen = "all",
    em.by = "algo",
    em.algo = c("EMmean", "EMcv"),
    metric.select = "AUCroc",
    metric.select.thresh = AUC_DISCARD_THRESH,
    metric.eval = c("AUCroc", "TSS"),
    var.import = 0,
    seed.val = 42
  )

  saveRDS(bm_em, file.path(models_dir, "bm_em.rds"))

  log_msg("06_train_ensemble_sdm:", species, "-- trained", length(SDM_ALGORITHMS),
          "algorithms x", CV_NB_REP, "CV reps x", PA_NB_REP, "PA sets")
}

invisible(run_per_species(target_species, train_one_species))

log_msg("06_train_ensemble_sdm: done.")
