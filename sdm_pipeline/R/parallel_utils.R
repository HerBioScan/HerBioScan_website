# =====================================================
# Shared parallel task runner, used by 06_variable_selection.R,
# 07_train_ensemble_sdm.R and 08_project_current.R (species-level tasks,
# via the run_per_species() wrapper below) and 09_project_future_
# scenarios.R (species x scenario-level tasks, called directly -- added
# 2026-09-06 after species-level parallelism turned out to cap stage 09's
# useful concurrency at 9 (one worker per species, each looping its 15
# scenarios sequentially inside a single call) regardless of how many
# workers were configured, leaving a 10-worker pool mostly idle and
# making one slow species the bottleneck for the whole stage. Flattening
# to 135 independent (species, scenario) tasks lets any worker pick up
# any remaining combination, so idle workers no longer wait behind a
# single species' backlog. run_per_species() is kept as a thin wrapper
# over this so 06/07/08 -- which only ever have 9 independent tasks
# anyway -- don't need to change.
#
# Uses a PSOCK cluster (works on Windows, unlike FORK). Each worker is
# a fresh R process, so it must re-source config.R/utils.R itself --
# nothing from the calling process's environment (e.g. a loaded
# SpatRaster, which holds a C++ pointer that doesn't survive crossing
# a process boundary) can be relied on inside worker_fun. worker_fun
# is expected to load whatever raster/model data it needs from disk
# itself, not receive it as a captured variable.
# =====================================================

run_parallel <- function(tasks, worker_fun, stage_name = "stage",
                          max_cluster_restarts = 3, task_label = as.character) {
  wrapped <- function(task) {
    tryCatch(worker_fun(task), error = function(e) {
      log_msg("run_parallel:", task_label(task), "-- FAILED:", conditionMessage(e))
      NULL
    })
  }

  if (N_WORKERS <= 1 || length(tasks) <= 1) {
    return(pbapply::pblapply(tasks, wrapped))
  }

  # A worker process dying mid-batch (e.g. OOM, seen in practice reading
  # predictors_masked.tif) breaks that worker's PSOCK socket, which
  # surfaces as a serialize/unserialize connection error from pblapply
  # itself -- one level above wrapped()'s tryCatch, so it can't be caught
  # per-species. Instead, catch it around the whole batch, stand up a
  # fresh cluster, and retry the batch: worker_fun is expected to be
  # resumable (skip species with outputs already on disk, same convention
  # as 08_project_current.R) so a retry doesn't redo finished work.
  new_cluster <- function() {
    # outfile = "" makes each worker's stdout/stderr inherit this console
    # session's own streams (instead of being discarded), so per-species
    # log_msg() lines print live in the same terminal -- this can visually
    # interleave with pbapply's progress bar below (both write to the same
    # terminal from different processes/frames), an accepted cosmetic
    # tradeoff in exchange for both being visible live.
    #
    # That live stream is NOT the same thing as run_pipeline.R's
    # logs/<stage>.log: sink() in run_pipeline.R only redirects the
    # *calling* R session's own output, and has zero effect on what a
    # separate OS process (each worker here) writes -- so without the
    # per-worker sink() below, everything a worker prints (biomod2's own
    # "Running model.../progress bars, and every log_msg() call inside
    # worker_fun, including run_per_species()'s own FAILED message above)
    # would only ever exist live in the terminal, never persisted anywhere.
    # Each worker sinking its own output+message streams here (split=TRUE,
    # same pattern run_pipeline.R itself uses) fixes that: live visibility
    # is kept, and a permanent per-worker record now also exists on disk.
    cl <- parallel::makeCluster(N_WORKERS, outfile = "")
    parallel::clusterEvalQ(cl, {
      source("config.R")
      source("R/utils.R")
    })
    worker_log_dir <- file.path(DIR_LOGS, "workers")
    ensure_dir(worker_log_dir)
    parallel::clusterApply(cl, seq_along(cl), function(i, stage_name, worker_log_dir) {
      log_path <- file.path(worker_log_dir,
                             paste0(stage_name, "_worker", i, "_pid", Sys.getpid(), ".log"))
      worker_con <<- file(log_path, open = "wt")
      sink(worker_con, type = "output", split = TRUE)
      sink(worker_con, type = "message")
      invisible(NULL)
    }, stage_name = stage_name, worker_log_dir = worker_log_dir)
    # Both worker_fun and task_label are free variables inside wrapped()
    # (closures over run_parallel()'s own arguments) -- referencing them
    # via lexical scoping alone is NOT enough for a PSOCK worker to
    # resolve them when wrapped() is shipped over and evaluated there
    # (confirmed via a dry run, 2026-09-06: "object 'task_label' not
    # found" on every worker until this export was added), so both must
    # be explicitly pushed into each worker's global environment.
    parallel::clusterExport(cl, c("worker_fun", "task_label"), envir = environment())
    cl
  }

  for (attempt in seq_len(max_cluster_restarts + 1)) {
    cl <- new_cluster()
    result <- tryCatch(
      # clusterApplyLB hands each idle worker the next task one at a time.
      # pbapply::pblapply(cl=) -> parLapply pre-splits `tasks` into one FIXED
      # slice per worker (pboptions(use_lb) defaults FALSE, and parLapplyLB
      # still chunks statically by default), so in stage 09 (405 tasks, species-
      # major order) two workers owned each species' whole list: workers whose
      # slice was mostly already-projected went idle for days while the others
      # ground through ~23 x 4 h tasks (observed 2026-09-20). Trade-off: no
      # pbapply progress bar in the parallel branch (log_msg lines cover it).
      parallel::clusterApplyLB(cl, tasks, wrapped),
      error = function(e) {
        log_msg("run_parallel: cluster died mid-batch (", conditionMessage(e),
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

  stop("run_parallel: cluster died on every attempt (", max_cluster_restarts + 1,
       ") -- giving up. Check for an underlying resource issue (e.g. RAM) rather ",
       "than retrying again.")
}

# Thin species-only wrapper over run_parallel(), used by 06/07/08 -- those
# stages only ever have 9 independent (one per species) tasks, so the
# flattening run_parallel() otherwise enables buys them nothing.
run_per_species <- function(target_species, worker_fun, max_cluster_restarts = 3,
                             stage_name = "stage") {
  run_parallel(target_species, worker_fun, stage_name = stage_name,
               max_cluster_restarts = max_cluster_restarts, task_label = identity)
}
