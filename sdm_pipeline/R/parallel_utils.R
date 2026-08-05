# =====================================================
# Shared per-species parallel runner, used by 06_train_ensemble_sdm.R
# and 07_project_and_export.R -- the two stages that loop over the
# modelable species set doing genuinely independent, expensive work.
#
# Uses a PSOCK cluster (works on Windows, unlike FORK). Each worker is
# a fresh R process, so it must re-source config.R/utils.R itself --
# nothing from the calling process's environment (e.g. a loaded
# SpatRaster, which holds a C++ pointer that doesn't survive crossing
# a process boundary) can be relied on inside worker_fun. worker_fun
# is expected to load whatever raster/model data it needs from disk
# itself, not receive it as a captured variable.
# =====================================================

run_per_species <- function(target_species, worker_fun) {
  wrapped <- function(sp) {
    tryCatch(worker_fun(sp), error = function(e) {
      log_msg("run_per_species:", sp, "-- FAILED:", conditionMessage(e))
      NULL
    })
  }

  if (N_WORKERS <= 1 || length(target_species) <= 1) {
    return(pbapply::pblapply(target_species, wrapped))
  }

  # outfile = "" makes each worker's stdout/stderr inherit this console
  # session's own streams (instead of being discarded), so per-species
  # log_msg() lines print live in the same terminal -- this can visually
  # interleave with pbapply's progress bar below (both write to the same
  # terminal from different processes/frames), an accepted cosmetic
  # tradeoff in exchange for both being visible live.
  cl <- parallel::makeCluster(N_WORKERS, outfile = "")
  on.exit(parallel::stopCluster(cl), add = TRUE)

  parallel::clusterEvalQ(cl, {
    source("config.R")
    source("R/utils.R")
  })
  parallel::clusterExport(cl, "worker_fun", envir = environment())

  pbapply::pblapply(target_species, wrapped, cl = cl)
}
