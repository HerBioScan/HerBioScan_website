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

run_per_species <- function(target_species, worker_fun, max_cluster_restarts = 3) {
  wrapped <- function(sp) {
    tryCatch(worker_fun(sp), error = function(e) {
      log_msg("run_per_species:", sp, "-- FAILED:", conditionMessage(e))
      NULL
    })
  }

  if (N_WORKERS <= 1 || length(target_species) <= 1) {
    return(pbapply::pblapply(target_species, wrapped))
  }

  # A worker process dying mid-batch (e.g. OOM, seen in practice reading
  # predictors_masked.tif) breaks that worker's PSOCK socket, which
  # surfaces as a serialize/unserialize connection error from pblapply
  # itself -- one level above wrapped()'s tryCatch, so it can't be caught
  # per-species. Instead, catch it around the whole batch, stand up a
  # fresh cluster, and retry the batch: worker_fun is expected to be
  # resumable (skip species with outputs already on disk, same convention
  # as 07_project_and_export.R) so a retry doesn't redo finished work.
  new_cluster <- function() {
    # outfile = "" makes each worker's stdout/stderr inherit this console
    # session's own streams (instead of being discarded), so per-species
    # log_msg() lines print live in the same terminal -- this can visually
    # interleave with pbapply's progress bar below (both write to the same
    # terminal from different processes/frames), an accepted cosmetic
    # tradeoff in exchange for both being visible live.
    cl <- parallel::makeCluster(N_WORKERS, outfile = "")
    parallel::clusterEvalQ(cl, {
      source("config.R")
      source("R/utils.R")
    })
    parallel::clusterExport(cl, "worker_fun", envir = environment())
    cl
  }

  for (attempt in seq_len(max_cluster_restarts + 1)) {
    cl <- new_cluster()
    result <- tryCatch(
      pbapply::pblapply(target_species, wrapped, cl = cl),
      error = function(e) {
        log_msg("run_per_species: cluster died mid-batch (", conditionMessage(e),
                 ") -- restarting cluster and retrying (attempt ", attempt, "/",
                 max_cluster_restarts + 1, ")")
        NULL
      }
    )
    # If the cluster died mid-batch above, its sockets are already broken --
    # stopCluster() tries to write a shutdown message down each one and
    # throws "error writing to connection", which (uncaught) would abort
    # the whole retry loop after just one failed attempt instead of
    # max_cluster_restarts. A cluster we're discarding anyway doesn't need
    # a clean shutdown, so swallow that failure and move on to retrying.
    tryCatch(parallel::stopCluster(cl), error = function(e) NULL)
    if (!is.null(result)) return(result)
  }

  stop("run_per_species: cluster died on every attempt (", max_cluster_restarts + 1,
       ") -- giving up. Check for an underlying resource issue (e.g. RAM) rather ",
       "than retrying again.")
}
