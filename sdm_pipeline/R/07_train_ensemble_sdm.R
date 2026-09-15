# =====================================================
# 07: Train the ensemble SDM (GLM + GAM + RF) per species via
#     biomod2, using AUC-weighted combination (computed by hand
#     from surviving-replicate AUCs, more faithful to the
#     geoSABINA paper's stated method than sabinaNSDM's own
#     current flat-pooled ensembling -- see README).
#
#     NOTE: biomod2 4.3.4.6's evaluation metric name is
#     "AUCroc", not "ROC" (a real cross-version API break hit
#     during development -- do not revert this).
#
#     Loads each species' own predictor subset from
#     06_variable_selection.R (data/env/selected/<slug>.tif) rather than
#     one shared predictors_masked.tif -- see that file's header for why
#     variable selection is per-species now.
#
#     Also loads that same stage's persisted background points
#     (<slug>_background.csv) and reuses them as the model's PA points,
#     mirroring sabinaNSDM's own biomod_format() (utils.R:45-65): the
#     background rows are marked NA in resp.var, then
#     BIOMOD_FormatingData(PA.strategy="random",
#     PA.nb.absences=nrow(background)) draws exactly the size of that
#     NA-marked pool -- i.e. 100% of it, deterministically -- which is
#     why PA.nb.rep=1 (hardcoded below, not a config constant) is
#     correct: a "replicate" of drawing the whole pool is identical
#     every time. An earlier version of this file had
#     BIOMOD_FormatingData() draw 3 independent fresh random background
#     sets, unrelated to what stage 06 selected variables against --
#     fixed here so selection and modeling see the same points.
#
#     Cross-validation is plain CV.strategy="random" for every species,
#     matching sabinaNSDM's own actual practice (neither its package
#     default nor geoSABINA/database's real production run activates its
#     spatialCV mechanism -- see config.R's header). A spatial-block-first
#     design (build_spatial_cv_table(), R/utils.R) was tried and dropped
#     (2026-09-05): it only succeeded for the single highest-count species
#     (alatus), leaving every other species on a random-CV fallback --
#     two non-comparable evaluation methodologies (spatial block CV is
#     deliberately stricter than random CV) in the same
#     summary_metrics_all_species.csv, which sabinaNSDM's own results
#     don't have to contend with either. cv_method is still recorded per
#     species in Values/<dotname>._replica.csv (always "random" now) so
#     this stays an explicit, visible column rather than an assumption.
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
  dotname <- species_dotname(species)
  species_dir <- file.path(DIR_OUTPUTS, slug)
  models_dir <- file.path(species_dir, "models")
  values_dir <- file.path(species_dir, "Values")
  ensure_dir(models_dir)
  ensure_dir(values_dir)

  # Resumable, same convention as 08_project_current.R: if a worker
  # crashes (e.g. OOM) mid-batch, run_per_species() retries the whole
  # remaining species list against a fresh cluster -- checked before
  # predictors_masked is loaded below so a retry doesn't pay that (large,
  # memory-heavy) load again for species that already finished.
  required_train_files <- c(
    file.path(models_dir, "bm_mod.rds"), file.path(models_dir, "bm_em.rds"),
    file.path(values_dir, paste0(dotname, "._replica.csv")),
    file.path(values_dir, paste0(dotname, "._indvar.csv"))
  )
  if (all(file.exists(required_train_files))) {
    log_msg("07_train_ensemble_sdm:", species, "-- already trained, skipping")
    return(invisible(NULL))
  }

  # Loaded here, not at file scope: under run_per_species()'s PSOCK
  # cluster, each worker is a fresh process, and a SpatRaster's C++
  # pointer doesn't survive being captured from the parent process.
  library(biomod2)
  library(terra)
  library(dplyr)
  predictors_selected <- rast(file.path(DIR_ENV, "selected", paste0(slug, ".tif")))

  occ <- read_species_csv(DIR_OCC_THINNED, species)
  if (is.null(occ) || nrow(occ) < MIN_POINTS_PER_SPECIES) {
    log_msg("07_train_ensemble_sdm: skipping", species, "-- insufficient thinned points")
    return(invisible(NULL))
  }

  background_csv <- file.path(DIR_ENV, "selected", paste0(slug, "_background.csv"))
  if (!file.exists(background_csv)) {
    log_msg("07_train_ensemble_sdm: skipping", species,
             "-- no background points from stage 06 (", background_csv, "not found)")
    return(invisible(NULL))
  }
  background_xy <- read.csv(background_csv, stringsAsFactors = FALSE)

  # Mirrors utils.R's biomod_format() exactly: presence rows get pa=1,
  # the reused background rows get pa=NA so BIOMOD_FormatingData()'s
  # PA.strategy="random" draws its pseudo-absences from this pool -- see
  # this file's header for why nrow(background_xy) as PA.nb.absences
  # means the whole pool is taken, and PA.nb.rep=1 is therefore correct.
  resp_xy <- rbind(occ[, c("decimalLongitude", "decimalLatitude")], background_xy)
  resp_var <- c(rep(1, nrow(occ)), rep(NA, nrow(background_xy)))

  bm_data <- BIOMOD_FormatingData(
    resp.var = resp_var,
    resp.xy = resp_xy,
    resp.name = species_epithet(slug),
    expl.var = predictors_selected,
    PA.nb.rep = 1,
    PA.nb.absences = nrow(background_xy),
    PA.strategy = "random"
  )

  # Plain random CV for every species, matching sabinaNSDM's own actual
  # practice -- config.R's header notes neither sabinaNSDM's own package
  # default nor geoSABINA/database's real production run ever activates
  # its spatialCV mechanism; both use random CV. An earlier version of
  # this file attempted spatial-block CV first (build_spatial_cv_table(),
  # R/utils.R) with a fallback to random CV for species where block
  # construction failed (small species without enough points per fold) --
  # dropped (2026-09-05) because it only succeeded for the single
  # highest-count species (alatus, 126 points) while every other species
  # fell back to random, leaving two non-comparable evaluation
  # methodologies in the same summary_metrics_all_species.csv (spatial
  # block CV is deliberately stricter/more conservative than random CV,
  # since it removes the spatial-autocorrelation leakage random CV allows
  # between train/test points) -- a real problem for any downstream
  # cross-species evaluation, and not a comparison sabinaNSDM's own
  # results have to contend with either. cv_method is kept as a column
  # (always "random" now) rather than removed, so this stays visible/
  # explicit rather than assumed.
  cv_method <- "random"
  bm_mod <- BIOMOD_Modeling(
    bm.format = bm_data,
    modeling.id = "sdm",
    models = SDM_ALGORITHMS,
    OPT.strategy = OPT_STRATEGY,
    CV.strategy = "random",
    CV.nb.rep = CV_NB_REP,
    CV.perc = TRAIN_SPLIT,
    metric.eval = SDM_METRICS,
    # Set explicitly rather than left to biomod2's own defaults, which
    # are hardcoded inside sabinaNSDM's own BIOMOD_Modeling() call
    # (GeneralModel.R:276,278,280) -- pinning them here avoids a silent
    # behaviour change if the installed biomod2 version's defaults ever
    # differ from what these were validated against.
    scale.models = FALSE,
    prevalence = 0.5,
    CV.do.full.models = FALSE,
    var.import = 3,
    seed.val = 42
  )

  saveRDS(bm_mod, file.path(models_dir, "bm_mod.rds"))

  evals <- get_evaluations(bm_mod)

  # NOTE: `validation` (the AUC/TSS score itself) is already on a natural
  # 0-1 (AUC) / -1..1 (TSS) scale in this biomod2 version -- no /1000
  # rescaling needed here. Only `cutoff` (a raw prediction-space threshold,
  # since biomod2 stores predictions as 0-1000 integers internally) needs
  # that conversion -- see 08_project_current.R.
  # sd_auc/sd_tss capture fold-to-fold spread (4 block-CV replicates or
  # CV_NB_REP random-CV replicates, depending on cv_method) -- a point
  # estimate alone doesn't distinguish a stable AUC=0.90 from a noisy one,
  # which matters more here than in a larger-N dataset.
  algo_summary <- evals %>%
    filter(metric.eval == "AUCroc") %>%
    group_by(algo) %>%
    summarise(
      n_replicates = n(),
      n_surviving = sum(validation >= AUC_DISCARD_THRESH, na.rm = TRUE),
      mean_auc_surviving = mean(validation[validation >= AUC_DISCARD_THRESH], na.rm = TRUE),
      mean_auc_all = mean(validation, na.rm = TRUE),
      sd_auc = sd(validation, na.rm = TRUE),
      .groups = "drop"
    )

  tss_summary <- evals %>%
    filter(metric.eval == "TSS") %>%
    group_by(algo) %>%
    summarise(mean_tss = mean(validation, na.rm = TRUE),
              sd_tss = sd(validation, na.rm = TRUE), .groups = "drop")

  algo_summary <- algo_summary %>%
    left_join(tss_summary, by = "algo") %>%
    mutate(auc_for_weight = mean_auc_surviving, cv_method = cv_method)

  # An algorithm with zero surviving replicates (every CV rep fell below
  # AUC_DISCARD_THRESH -- mean_auc_surviving is NA, e.g. Dipterocarpus
  # hasseltii's GAM, 0/10 survived, 2026-09-06) is excluded from bm_em
  # entirely by BIOMOD_EnsembleModeling's own metric.select.thresh below --
  # its EMmean/EMcv layers simply never get built. Computing weight over
  # the full unfiltered table would let that one NA auc_for_weight
  # propagate through sum() and turn EVERY algorithm's weight into NA, and
  # 08/09_project_*.R's per-algo raster-extraction loop (which just reads
  # this saved algo list back and assumes every row has a real layer)
  # would then crash outright trying to pull a layer that was never built
  # ("[subset] no (valid) layer selected"). Weight is therefore computed
  # only over the surviving subset, and algo_weights.rds -- what 08/09
  # actually consume -- keeps only that subset; the full table, GAM's NA
  # row included, still goes to the per-species CSV below for audit
  # visibility (so a discarded algorithm stays visible, not silently gone).
  surviving_summary <- algo_summary %>%
    filter(n_surviving > 0) %>%
    mutate(weight = auc_for_weight / sum(auc_for_weight))
  algo_summary <- algo_summary %>%
    left_join(surviving_summary %>% select(algo, weight), by = "algo")

  write.csv(algo_summary, file.path(values_dir, paste0(dotname, "._replica.csv")), row.names = FALSE)
  saveRDS(surviving_summary, file.path(models_dir, "algo_weights.rds"))

  var_imp <- get_variables_importance(bm_mod) %>%
    group_by(expl.var) %>%
    summarise(mean_importance = mean(var.imp, na.rm = TRUE), .groups = "drop") %>%
    arrange(desc(mean_importance))
  write.csv(var_imp, file.path(values_dir, paste0(dotname, "._indvar.csv")), row.names = FALSE)

  bm_em <- BIOMOD_EnsembleModeling(
    bm.mod = bm_mod,
    models.chosen = "all",
    em.by = "algo",
    em.algo = c("EMmean", "EMcv"),
    metric.select = "AUCroc",
    metric.select.thresh = AUC_DISCARD_THRESH,
    metric.eval = SDM_METRICS,
    var.import = 0,
    seed.val = 42
  )

  saveRDS(bm_em, file.path(models_dir, "bm_em.rds"))

  log_msg("07_train_ensemble_sdm:", species, "-- trained", length(SDM_ALGORITHMS),
          "algorithms, cv_method =", cv_method, ", PA points reused from stage 06 =",
          nrow(background_xy))
}

invisible(run_per_species(target_species, train_one_species, stage_name = "07_train_ensemble_sdm"))

log_msg("07_train_ensemble_sdm: done.")
