# =====================================================
# Orchestrator: sources 00 -> 08 in order.
# Must be run with the working directory set to sdm_pipeline/, e.g.:
#   cd sdm_pipeline && Rscript run_pipeline.R
# =====================================================

if (!file.exists("config.R")) {
  stop("run_pipeline.R must be run with the working directory set to sdm_pipeline/ (config.R not found in getwd()).")
}

source("config.R")
source("R/utils.R")
source("R/parallel_utils.R")

steps <- c(
  "R/00_setup_check.R",
  "R/01_extract_occurrences.R",
  "R/02_qc_coordinates.R",
  "R/03_fetch_environmental_data.R",
  "R/03b_thin_coordinates.R",
  "R/04_variable_selection.R",
  "R/05_generate_background.R",
  "R/06_train_ensemble_sdm.R",
  "R/07_project_and_export.R",
  "R/08_generate_color_previews.R"
)

for (step in steps) {
  log_msg("=====", "Running", step, "=====")
  source(step)
}

log_msg("Pipeline complete. See outputs/summary_metrics_all_species.csv")
