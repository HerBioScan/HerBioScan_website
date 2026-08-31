# =====================================================
# 05: Build a Southeast Asia country-union mask and clip the FULL
#     predictor stack to it (predictors_masked.tif).
#
#     Reordered ahead of variable selection as part of the per-species
#     covariate-selection rebuild: selection now has to run per species
#     (see 06_variable_selection.R) on the SE-Asia-masked stack, mirroring
#     sabinaNSDM's own select_cov(), which runs at the Regional scale
#     after the study-extent mask is already applied -- not before, as
#     the old pooled-selection design here used to do. This stage
#     therefore now reads predictors_full.tif directly (all candidate
#     variables, unfiltered) rather than a pre-selected subset; nothing
#     about the masking logic itself changed, only its input.
# =====================================================

library(terra)
library(rnaturalearth)
library(sf)

predictors_full <- rast(file.path(DIR_ENV, "predictors_full.tif"))

countries <- ne_countries(scale = "medium", returnclass = "sf")
study_countries <- countries[countries$iso_a3 %in% STUDY_COUNTRIES_ISO3, ]

log_msg("05_generate_background:", nrow(study_countries), "of",
        length(STUDY_COUNTRIES_ISO3), "study countries matched in rnaturalearth")

study_mask_vect <- vect(study_countries)
study_mask_vect <- project(study_mask_vect, TARGET_CRS)

predictors_masked <- mask(predictors_full, study_mask_vect)
predictors_masked <- crop(predictors_masked, study_mask_vect)

writeRaster(predictors_masked, file.path(DIR_ENV, "predictors_masked.tif"), overwrite = TRUE)

log_msg("05_generate_background: done. predictors_masked.tif written (all candidate variables, unfiltered).")
