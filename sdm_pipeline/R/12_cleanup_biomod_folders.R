# =====================================================
# 12: Delete each species' raw biomod2 working folder (named after the
#     species, e.g. "Dipterocarpus.alatus/", created by
#     BIOMOD_FormatingData() in 07_train_ensemble_sdm.R) once every
#     output that could still need it is confirmed present -- current-
#     climate projection (08) and every future scenario (09), both
#     unconditional stages as of this pipeline's current step list.
#     Mirrors sabinaNSDM's own rm.biomod.folder=TRUE default
#     (GeneralModel.R), adapted for this pipeline's separately-resumable
#     stages: see config.R's CLEANUP_BIOMOD_FOLDERS comment for why this
#     can't just run right after 07 or 08 the way sabinaNSDM's single-
#     pass-per-species function does -- 08 and 09 both reload the
#     underlying per-algorithm model files from that same folder on disk
#     every time they call BIOMOD_EnsembleForecasting(). A species not
#     yet fully done is skipped and logged, not deleted.
# =====================================================

if (!CLEANUP_BIOMOD_FOLDERS) {
  log_msg("12_cleanup_biomod_folders: CLEANUP_BIOMOD_FOLDERS is FALSE",
          "(set SDM_CLEANUP_BIOMOD=false to disable) -- skipping.")
} else {

thinning_log <- read.csv(THINNING_LOG_FILE, stringsAsFactors = FALSE)
target_species <- thinning_log$species[thinning_log$modelable]

freed_total_mb <- 0
for (species in target_species) {
  slug <- species_to_slug(species)
  dotname <- species_dotname(species)
  biomod_dir <- file.path(PIPELINE_ROOT, dotname)

  if (!dir.exists(biomod_dir)) next  # already cleaned up, or 07 hasn't run yet

  required <- c(
    required_stage_outputs("R/08_project_current.R", slug, dotname),
    required_stage_outputs("R/09_project_future_scenarios.R", slug, dotname)
  )

  if (!all(file.exists(required))) {
    log_msg("12_cleanup_biomod_folders:", species, "-- not all outputs present yet, leaving",
            dotname, "in place")
    next
  }

  size_mb <- sum(file.info(list.files(biomod_dir, recursive = TRUE, full.names = TRUE))$size,
                 na.rm = TRUE) / 1e6
  unlink(biomod_dir, recursive = TRUE)
  freed_total_mb <- freed_total_mb + size_mb
  log_msg("12_cleanup_biomod_folders:", species, "-- deleted", dotname,
          sprintf("(%.0f MB freed)", size_mb))
}

log_msg("12_cleanup_biomod_folders: done --", sprintf("%.0f MB", freed_total_mb), "freed this run.")

} # CLEANUP_BIOMOD_FOLDERS
