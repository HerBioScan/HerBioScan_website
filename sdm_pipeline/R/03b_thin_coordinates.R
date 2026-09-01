# =====================================================
# 03b: Spatial thinning -- raster-cell-resolution deduplication,
#      mirroring sabinaNSDM::NSDM.FormattingData()'s actual current
#      thinning method (raster-cell dedup at the covariate's native
#      resolution -- not ecospat, which sabinaNSDM itself dropped in
#      v1.1.0) and geoSABINA/database's own sdms_trees.R, which calls
#      NSDM.FormattingData(..., Min.Dist.Global="resolution") explicitly
#      at the modeling stage. Prevents multiple occurrence points
#      landing in the same predictor pixel from pseudo-replicating in
#      training.
#
#      Runs after 03 (needs predictors_full.tif to know the resolution
#      actually in play -- CHELSA or the WorldClim fallback differ).
#
#      Also performs the authoritative MIN_POINTS_PER_SPECIES floor
#      check: THINNING_LOG_FILE's `modelable` column is the single
#      source every downstream stage reads to know which species to
#      process -- there is no fixed fallback-species swap, species that
#      don't clear the floor are simply skipped and logged.
#
#      Also writes a `confidence_tier` column ("high"/"moderate"/
#      "excluded", split at MIN_POINTS_HIGH_CONFIDENCE) alongside
#      `modelable` -- point counts here range from the tens up to ~190,
#      so a single pass/fail floor collapses a real reliability gradient
#      into one bit. Downstream stages that only need to know "should
#      this be modeled" keep using `modelable`; this column is for
#      reporting confidence alongside results, not gating.
# =====================================================

library(terra)
library(dplyr)

ensure_dir(DIR_OCC_THINNED)

predictors_full <- rast(file.path(DIR_ENV, "predictors_full.tif"))

target_species <- read.csv(SPECIES_LIST_FILE, stringsAsFactors = FALSE)$species

thinning_flags <- data.frame(row_key = character(), species = character(),
                              gbifID = character(), decimalLatitude = numeric(),
                              decimalLongitude = numeric(), reason = character(),
                              stringsAsFactors = FALSE)

thinning_log <- data.frame(species = character(), n_before = integer(),
                            n_after = integer(), stringsAsFactors = FALSE)

for (sp in target_species) {
  df <- read_species_csv(DIR_OCC_QC, sp)
  if (is.null(df) || nrow(df) == 0) {
    thinning_log <- rbind(thinning_log,
                           data.frame(species = sp, n_before = 0, n_after = 0))
    next
  }

  cell <- terra::cellFromXY(predictors_full, df[, c("decimalLongitude", "decimalLatitude")])
  dup <- duplicated(cell)

  dropped <- df[dup, ]
  if (nrow(dropped) > 0) {
    thinning_flags <- rbind(thinning_flags, data.frame(
      row_key = dropped$row_key, species = sp,
      gbifID = dropped$gbifID,
      decimalLatitude = dropped$decimalLatitude,
      decimalLongitude = dropped$decimalLongitude,
      reason = "spatial_thin_same_predictor_cell"
    ))
  }

  df_thinned <- df[!dup, ]
  write_species_csv(df_thinned, DIR_OCC_THINNED, sp)
  thinning_log <- rbind(thinning_log,
                         data.frame(species = sp, n_before = nrow(df), n_after = nrow(df_thinned)))
  log_msg("03b_thin_coordinates:", sp, "->", nrow(df_thinned), "of", nrow(df),
          "points retained after spatial thinning")
}

write.csv(thinning_flags, file.path(DIR_OCC_THINNED, "thinning_flags.csv"), row.names = FALSE)

thinning_log$modelable <- thinning_log$n_after >= MIN_POINTS_PER_SPECIES
thinning_log$confidence_tier <- ifelse(
  thinning_log$n_after >= MIN_POINTS_HIGH_CONFIDENCE, "high",
  ifelse(thinning_log$modelable, "moderate", "excluded")
)
write.csv(thinning_log, THINNING_LOG_FILE, row.names = FALSE)

n_modelable <- sum(thinning_log$modelable)
log_msg("03b_thin_coordinates:", n_modelable, "of", nrow(thinning_log),
        "species clear MIN_POINTS_PER_SPECIES (", MIN_POINTS_PER_SPECIES,
        ") after thinning")

if (n_modelable == 0) {
  stop("03b_thin_coordinates: no species clear MIN_POINTS_PER_SPECIES after ",
       "thinning -- this indicates a data problem, not a normal skip scenario. Aborting.")
}

log_msg("03b_thin_coordinates: done.")
