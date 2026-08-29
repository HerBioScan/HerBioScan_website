# =====================================================
# Orchestrator: sources 00 -> 08 in order.
# Must be run with the working directory set to sdm_pipeline/, e.g.:
#   cd sdm_pipeline && Rscript run_pipeline.R
#
# Each stage's console output is captured to logs/<stage>.log and kept
# permanently (whether the stage succeeded or not) so a multi-hour run
# leaves a full per-stage audit trail without having to watch the
# terminal the whole time. Stages 06/07 also get a per-species
# completeness check: both loop over the modelable species list via
# run_per_species(), which catches a single worker's error, logs it,
# and moves on rather than failing the whole stage (see
# R/parallel_utils.R) -- exactly the gap that let 06 silently drop
# Dipterocarpus alatus and only surfaced two stages later as 07's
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

# 04/05 swapped from their original order as part of the per-species
# variable-selection rebuild: masking (now 04) has to run before
# selection (now 05), since selection runs per-species on the masked
# stack (mirrors sabinaNSDM's select_cov() running after the study-extent
# mask at the Regional scale) -- see 04_generate_background.R's header.
steps <- c(
  "R/00_setup_check.R", "R/01_extract_occurrences.R", "R/02_qc_coordinates.R",
  "R/03_fetch_environmental_data.R", "R/03b_thin_coordinates.R",
  "R/04_generate_background.R", "R/05_variable_selection.R",
  "R/06_train_ensemble_sdm.R", "R/07_project_and_export.R",
  "R/08_generate_color_previews.R"
)

# Opt-in (FETCH_FUTURE_SCENARIOS, config.R) -- not part of the default
# steps above since a 45-scenario future-climate fetch is a many-GB,
# multi-hour-to-multi-day undertaking a routine run (e.g. pilot
# validation) has no use for. Inserted after 03b, alongside 03's own
# current-climate fetch, when explicitly requested via SDM_FETCH_FUTURE=true.
if (FETCH_FUTURE_SCENARIOS) {
  insert_at <- which(steps == "R/03b_thin_coordinates.R")
  steps <- append(steps, "R/03c_fetch_future_environmental_data.R", after = insert_at)
}

DIR_LOGS <- file.path(PIPELINE_ROOT, "logs")
ensure_dir(DIR_LOGS)

# Required per-species output files for the two stages where a species
# can be silently dropped (see header comment). Not defined for other
# stages -- those either aren't per-species loops or already stop hard
# on any real error, so the tryCatch around source() below is enough.
required_outputs <- list(
  # 05 is now also a per-species loop (via run_per_species(), same as
  # 06/07) as of the per-species variable-selection rebuild -- it carries
  # the same silent-drop risk the header comment describes, so it gets
  # the same completeness check.
  "R/05_variable_selection.R" = function(slug) {
    c(file.path(DIR_ENV, "selected", paste0(slug, ".tif")),
      file.path(DIR_OUTPUTS, slug, "selected_variables.csv"))
  },
  "R/06_train_ensemble_sdm.R" = function(slug) {
    file.path(DIR_OUTPUTS, slug, c(
      "models/bm_mod.rds", "models/bm_em.rds",
      "evaluation_metrics.csv", "variable_importance.csv"
    ))
  },
  "R/07_project_and_export.R" = function(slug) {
    file.path(DIR_OUTPUTS, slug, c(
      "suitability_continuous.tif", "suitability_binary_tss.tif",
      "suitability_binary_roc.tif", "suitability_binary_p10.tif",
      "suitability_uncertainty.tif"
    ))
  }
)

check_stage_completeness <- function(step) {
  checker <- required_outputs[[step]]
  if (is.null(checker) || !file.exists(THINNING_LOG_FILE)) return(character(0))
  thinning_log <- read.csv(THINNING_LOG_FILE, stringsAsFactors = FALSE)
  target_species <- thinning_log$species[thinning_log$modelable]
  # PILOT_SPECIES (config.R), if set, restricts every per-species stage --
  # without this filter here too, a pilot run would fail this check for
  # every non-pilot species it deliberately skipped.
  if (!is.null(PILOT_SPECIES)) {
    target_species <- intersect(target_species, PILOT_SPECIES)
  }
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
  stage_error <- NULL
  tryCatch(
    source(step),
    error = function(e) stage_error <<- conditionMessage(e)
  )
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
