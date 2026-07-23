# =====================================================
# 03: Fetch environmental predictor layers for the SE Asia
#     study extent.
#     Primary: CHELSA v2.1 bioclim (19 vars), read via /vsicurl/
#     windowed GDAL reads so only the study-extent tile window
#     is downloaded, not the full global raster.
#     Fallback (explicit, logged, never silent): WorldClim 2.1
#     via geodata::worldclim_global(), used only if CHELSA's
#     remote /vsicurl/ reads fail.
#     Optional/stretch: SoilGrids edaphic variables (pH,
#     nitrogen, sand, organic carbon) via geodata::soil_world().
# =====================================================

library(terra)
library(geodata)

ensure_dir(DIR_ENV)

study_ext <- ext(STUDY_EXTENT["xmin"], STUDY_EXTENT["xmax"],
                  STUDY_EXTENT["ymin"], STUDY_EXTENT["ymax"])

fetch_chelsa <- function() {
  layers <- vector("list", CHELSA_N_BIOVARS)
  for (i in seq_len(CHELSA_N_BIOVARS)) {
    url <- sprintf("%s/CHELSA_bio%d_1981-2010_V.2.1.tif", CHELSA_BASE_URL, i)
    vsi_url <- paste0("/vsicurl/", url)
    r <- tryCatch(rast(vsi_url), error = function(e) NULL)
    if (is.null(r)) return(NULL)
    r_crop <- tryCatch(crop(r, study_ext), error = function(e) NULL)
    if (is.null(r_crop)) return(NULL)
    names(r_crop) <- paste0("bio", i)
    layers[[i]] <- r_crop
  }
  rast(layers)
}

fetch_worldclim <- function() {
  wc <- worldclim_global(var = "bio", res = 2.5, path = tempdir())
  wc_crop <- crop(wc, study_ext)
  names(wc_crop) <- paste0("bio", 1:19)
  wc_crop
}

source_used <- "CHELSA"
predictors <- tryCatch(fetch_chelsa(), error = function(e) NULL)

if (is.null(predictors) || nlyr(predictors) < CHELSA_N_BIOVARS) {
  log_msg("03_fetch_environmental_data: CHELSA fetch failed or incomplete, falling back to WorldClim")
  predictors <- fetch_worldclim()
  source_used <- "WorldClim"
}

# ---- Optional SoilGrids edaphic variables ----
soil_vars <- c("phh2o", "nitrogen", "sand", "soc")
soil_layers <- tryCatch({
  soil <- soil_world(var = soil_vars, depth = 5, stat = "mean", path = tempdir())
  soil_crop <- crop(soil, study_ext)
  soil_proj <- project(soil_crop, predictors)
  names(soil_proj) <- soil_vars
  soil_proj
}, error = function(e) {
  log_msg("03_fetch_environmental_data: SoilGrids fetch failed, skipping (non-blocking):", conditionMessage(e))
  NULL
})

if (!is.null(soil_layers)) {
  predictors <- c(predictors, soil_layers)
}

predictors <- project(predictors, TARGET_CRS)

writeRaster(predictors, file.path(DIR_ENV, "predictors_full.tif"), overwrite = TRUE)
writeLines(source_used, file.path(DIR_ENV, "source_used.txt"))

log_msg("03_fetch_environmental_data: done. Source used:", source_used,
        "--", nlyr(predictors), "layers written to predictors_full.tif")
