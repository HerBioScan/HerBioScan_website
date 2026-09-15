# =====================================================
# Orchestrator: sources 00 -> 12 in order.
# Must be run with the working directory set to sdm_pipeline/, e.g.:
#   cd sdm_pipeline && Rscript run_pipeline.R
#
# Each stage's console output is captured to logs/<stage>.log and kept
# permanently (whether the stage succeeded or not) so a multi-hour run
# leaves a full per-stage audit trail without having to watch the
# terminal the whole time. Stages 07/08 also get a per-species
# completeness check: both loop over the modelable species list via
# run_per_species(), which catches a single worker's error, logs it,
# and moves on rather than failing the whole stage (see
# R/parallel_utils.R) -- exactly the gap that let 07 silently drop
# Dipterocarpus alatus and only surfaced two stages later as 08's
# "no trained model found". The completeness check compares required
# output files against the modelable species list directly, so a
# silent per-species drop is caught the moment its stage finishes, not
# later. A stage with any issue stops the pipeline there instead of
# letting a later stage build on incomplete results.
# =====================================================

if (!file.exists("config.R")) {
  stop("run_pipeline.R must be run with the working directory set to sdm_pipeline/ (config.R not found in getwd()).")
}

source("config.R")
source("R/utils.R")
source("R/parallel_utils.R")

# 05/06 swapped from their original order as part of the per-species
# variable-selection rebuild: masking (05) has to run before selection
# (06), since selection runs per-species on the masked stack (mirrors
# sabinaNSDM's select_cov() running after the study-extent mask at the
# Regional scale) -- see 05_generate_background.R's header.
#
# 04 (future-climate fetch) and 09 (future-scenario projection) are
# unconditional, same as 03's own current-climate fetch -- not gated
# behind an opt-in flag. 04 runs right after 03b, alongside 03's fetch;
# 09 runs right after 08, once trained models and fetched future data
# both exist.
steps <- c(
  "R/00_setup_check.R", "R/01_extract_occurrences.R", "R/02_qc_coordinates.R",
  "R/03_fetch_environmental_data.R", "R/03b_thin_coordinates.R",
  "R/04_fetch_future_environmental_data.R",
  "R/05_generate_background.R", "R/06_variable_selection.R",
  "R/07_train_ensemble_sdm.R", "R/08_project_current.R",
  "R/09_project_future_scenarios.R",
  "R/10_export_web_assets.R", "R/11_generate_color_previews.R",
  "R/12_cleanup_biomod_folders.R"
)

# Escape hatch for running a subset of stages in one process while another
# stage runs independently elsewhere (e.g. 04's own days-long fetch running
# standalone in one process while this process exercises 05-08/10/11 without
# waiting on it) -- 04 and 09's data dependency only actually matters within
# 09 itself (which already degrades gracefully, per-scenario, if a scenario
# isn't fetched yet), not between 04 and 05-08. Comma-separated stage file
# paths (matching `steps` entries exactly) to exclude from this run.
skip_stages <- Sys.getenv("SDM_SKIP_STAGE_FILES", unset = "")
if (nzchar(skip_stages)) {
  steps <- setdiff(steps, trimws(strsplit(skip_stages, ",")[[1]]))
}

# DIR_LOGS itself now lives in config.R (so PSOCK cluster workers can see
# it too) -- just ensure it exists here.
ensure_dir(DIR_LOGS)

# Required per-species output files for the stages where a species can be
# silently dropped (see header comment). Not defined for other stages --
# those either aren't per-species loops or already stop hard on any real
# error, so the tryCatch around source() below is enough.
required_outputs <- list(
  "R/06_variable_selection.R" = function(slug) {
    c(file.path(DIR_ENV, "selected", paste0(slug, ".tif")),
      file.path(DIR_OUTPUTS, slug, "selected_variables.csv"))
  },
  "R/07_train_ensemble_sdm.R" = function(slug) {
    dotname <- gsub("_", ".", slug)
    c(file.path(DIR_OUTPUTS, slug, "models", c("bm_mod.rds", "bm_em.rds")),
      file.path(DIR_OUTPUTS, slug, "Values", paste0(dotname, c("._replica.csv", "._indvar.csv"))))
  },
  "R/08_project_current.R" = function(slug) {
    dotname <- gsub("_", ".", slug)
    c(required_stage_outputs("R/08_project_current.R", slug, dotname),
      file.path(DIR_OUTPUTS, slug, "Values", paste0(dotname, "._ensemble.csv")))
  },
  "R/09_project_future_scenarios.R" = function(slug) {
    required_stage_outputs("R/09_project_future_scenarios.R", slug, gsub("_", ".", slug))
  }
)

check_stage_completeness <- function(step) {
  checker <- required_outputs[[step]]
  if (is.null(checker) || !file.exists(THINNING_LOG_FILE)) return(character(0))
  thinning_log <- read.csv(THINNING_LOG_FILE, stringsAsFactors = FALSE)
  target_species <- thinning_log$species[thinning_log$modelable]
  incomplete <- Filter(function(sp) !all(file.exists(checker(species_to_slug(sp)))),
                        target_species)
  unlist(incomplete)
}

for (step in steps) {
  stage_name <- tools::file_path_sans_ext(basename(step))
  log_path <- file.path(DIR_LOGS, paste0(stage_name, ".log"))

  log_msg("=====", "Running", step, "=====")

  con <- file(log_path, open = "wt")
  sink(con, split = TRUE)
  # split=TRUE only covers the stdout stream (cat/print, i.e. every
  # log_msg() call) -- message()/warning() output (package startup
  # messages, terra/GDAL warnings) travels over R's separate "message"
  # stream, which sink(type="output") doesn't touch at all. Without this
  # second sink, that output would show in the terminal but be silently
  # missing from the log file. type="message" doesn't support split, so
  # this half is file-only (fine here since a background run has no one
  # watching the terminal live anyway) -- same reasoning as the per-worker
  # sink in R/parallel_utils.R's new_cluster().
  sink(con, type = "message")
  stage_error <- NULL
  tryCatch(
    source(step),
    error = function(e) stage_error <<- conditionMessage(e)
  )
  sink(type = "message")
  sink()
  close(con)

  incomplete_species <- check_stage_completeness(step)

  if (!is.null(stage_error) || length(incomplete_species) > 0) {
    log_msg("=====", step, "did NOT complete cleanly", "=====")
    if (!is.null(stage_error)) log_msg("  R error:", stage_error)
    if (length(incomplete_species) > 0) {
      log_msg("  Missing required output for:", paste(incomplete_species, collapse = ", "))
    }
    log_msg("  Log kept at:", log_path, "-- inspect it, fix the underlying issue,",
            "then rerun the pipeline (already-finished species/stages are skipped).")
    stop(step, " did not complete cleanly for all species -- see ", log_path)
  }

  log_msg("=====", step, "completed cleanly -- log kept at", log_path, "=====")
}

log_msg("Pipeline complete. See outputs/summary_metrics_all_species.csv")
