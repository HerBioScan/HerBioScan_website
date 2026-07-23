# =====================================================
# 05: Build a Southeast Asia country-union mask and clip the
#     selected predictor stack to it (predictors_masked.tif).
# =====================================================

library(terra)
library(rnaturalearth)
library(sf)

predictors_selected <- rast(file.path(DIR_ENV, "predictors_selected.tif"))

countries <- ne_countries(scale = "medium", returnclass = "sf")
study_countries <- countries[countries$iso_a3 %in% STUDY_COUNTRIES_ISO3, ]

log_msg("05_generate_background:", nrow(study_countries), "of",
        length(STUDY_COUNTRIES_ISO3), "study countries matched in rnaturalearth")

study_mask_vect <- vect(study_countries)
study_mask_vect <- project(study_mask_vect, TARGET_CRS)

predictors_masked <- mask(predictors_selected, study_mask_vect)
predictors_masked <- crop(predictors_masked, study_mask_vect)

writeRaster(predictors_masked, file.path(DIR_ENV, "predictors_masked.tif"), overwrite = TRUE)

log_msg("05_generate_background: done. predictors_masked.tif written.")
