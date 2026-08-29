# =====================================================
# 03c: Fetch future-climate (CHELSA v2.1 CMIP6) predictor layers for the
#      SE Asia study extent -- one per (GCM, SSP, period) scenario in
#      FUTURE_SCENARIOS (config.R), 45 scenarios by default (5 GCMs x 3
#      SSPs x 3 periods).
#
#      Data-fetch only. The actual future-scenario projection/modeling
#      stage (BIOMOD_EnsembleForecasting on already-trained models,
#      mirroring sabinaNSDM's own new.env/Scenarios mechanism,
#      GeneralModel.R:372-422) is a separate, deferred piece of work --
#      see SDM_Design_Recommendations.docx section 8. This stage exists so
#      that data is available if/when that projection stage is built.
#
#      Only runs when FETCH_FUTURE_SCENARIOS is TRUE (SDM_FETCH_FUTURE=true
#      env var) -- see config.R's comment for why this is opt-in rather
#      than part of every routine pipeline run: 45 scenarios x 19 bands is
#      a genuinely large, multi-hour-to-multi-day fetch with tens of GB of
#      output, not something a pilot-validation run needs.
#
#      Reuses split_extent()/fetch_chelsa_subtile() from R/utils.R --
#      the exact same tiled /vsicurl/ retry logic 03_fetch_environmental_
#      data.R uses for current climate, not a second copy.
#
#      No WorldClim fallback: WorldClim doesn't provide equivalent CMIP6
#      future layers. A scenario that fails after CHELSA retries is
#      logged and skipped, not aborting the other scenarios -- with 45
#      scenarios and multi-hour runtimes, one bad scenario shouldn't cost
#      the whole fetch.
#
#      Resumable per scenario (skip and log if that scenario's output
#      already exists) -- given the scale, this is expected to run across
#      multiple sessions, not complete in one sitting.
# =====================================================

library(terra)

if (!FETCH_FUTURE_SCENARIOS) {
  log_msg("03c_fetch_future_environmental_data: FETCH_FUTURE_SCENARIOS is FALSE",
          "(set SDM_FETCH_FUTURE=true to enable) -- skipping.")
} else {

# Same HTTP-layer hardening as 03_fetch_environmental_data.R -- see that
# file's header comment for the full reasoning (truncated-response
# caching, stalled-transfer timeouts). Repeated here rather than assumed
# already-set so this stage is runnable/resumable independently of 03.
Sys.setenv(
  GDAL_HTTP_MAX_RETRY = "3",
  GDAL_HTTP_RETRY_DELAY = "5",
  GDAL_HTTP_TIMEOUT = "120",
  GDAL_HTTP_LOW_SPEED_LIMIT = "1024",
  GDAL_HTTP_LOW_SPEED_TIME = "60"
)

ensure_dir(DIR_ENV_FUTURE)

predictors_full <- rast(file.path(DIR_ENV, "predictors_full.tif"))
soil_vars <- c("phh2o", "nitrogen", "sand", "soc")
# Soil doesn't vary by climate scenario -- reused from the already-fetched
# current-climate predictors, not re-fetched 45 times.
soil_layers <- predictors_full[[soil_vars]]

chelsa_future_url <- function(bio_num, gcm, ssp, period) {
  sprintf(
    "%s/%s/%s/%s/bio/CHELSA_bio%d_%s_%s_%s_V.2.1.tif",
    CHELSA_FUTURE_BASE_URL, period, gcm, ssp, bio_num, period, tolower(gcm), ssp
  )
}

# Same tiling strategy as fetch_chelsa_band() in 03_fetch_environmental_
# data.R, parameterized by scenario -- kept here rather than also moved to
# utils.R since it's specific to the future-scenario URL shape, unlike
# split_extent()/fetch_chelsa_subtile() which are identical in both files.
fetch_future_band <- function(i, gcm, ssp, period, max_attempts = 2) {
  url <- chelsa_future_url(i, gcm, ssp, period)
  sub_exts <- split_extent(STUDY_EXTENT, CHELSA_TILE_GRID[1], CHELSA_TILE_GRID[2])
  n_tiles <- length(sub_exts)

  tiles <- vector("list", n_tiles)
  for (t in seq_len(n_tiles)) {
    tile_label <- sprintf("bio%d[tile %d/%d]", i, t, n_tiles)
    tiles[[t]] <- fetch_chelsa_subtile(url, sub_exts[[t]], t, tile_label, max_attempts)
    if (is.null(tiles[[t]])) {
      log_msg("03c_fetch_future_environmental_data: bio", i, " tile ", t, "/", n_tiles,
              " failed after retries")
      return(NULL)
    }
  }
  if (n_tiles == 1) tiles[[1]] else do.call(terra::merge, tiles)
}

fetch_future_scenario <- function(gcm, ssp, period) {
  layers <- vector("list", CHELSA_N_BIOVARS)
  for (i in seq_len(CHELSA_N_BIOVARS)) {
    r_crop <- fetch_future_band(i, gcm, ssp, period)
    if (is.null(r_crop)) return(NULL)
    names(r_crop) <- paste0("bio", i)
    layers[[i]] <- r_crop
  }
  rast(layers)
}

n_scenarios <- nrow(FUTURE_SCENARIOS)
for (s in seq_len(n_scenarios)) {
  gcm <- FUTURE_SCENARIOS$gcm[s]
  ssp <- FUTURE_SCENARIOS$ssp[s]
  period <- FUTURE_SCENARIOS$period[s]
  scenario_name <- future_scenario_name(gcm, ssp, period)
  scenario_dir <- file.path(DIR_ENV_FUTURE, scenario_name)
  out_path <- file.path(scenario_dir, "predictors_future_full.tif")

  if (file.exists(out_path)) {
    log_msg("03c_fetch_future_environmental_data: scenario", s, "of", n_scenarios,
            "(", scenario_name, ") -- already fetched, skipping")
    next
  }

  log_msg("03c_fetch_future_environmental_data: scenario", s, "of", n_scenarios,
          "(", scenario_name, ") -- fetching", CHELSA_N_BIOVARS, "bio bands")

  bio_layers <- tryCatch(fetch_future_scenario(gcm, ssp, period), error = function(e) {
    log_msg("03c_fetch_future_environmental_data: scenario", s, "(", scenario_name,
            ") failed:", conditionMessage(e))
    NULL
  })

  if (is.null(bio_layers) || nlyr(bio_layers) < CHELSA_N_BIOVARS) {
    log_msg("03c_fetch_future_environmental_data: scenario", s, "(", scenario_name,
            ") incomplete after retries -- skipping this scenario, continuing with the rest")
    next
  }

  predictors_future <- c(bio_layers, soil_layers)
  predictors_future <- project(predictors_future, TARGET_CRS)

  ensure_dir(scenario_dir)
  writeRaster(predictors_future, out_path, overwrite = TRUE)

  log_msg("03c_fetch_future_environmental_data: scenario", s, "of", n_scenarios,
          "(", scenario_name, ") -- done,", nlyr(predictors_future), "layers written")
}

log_msg("03c_fetch_future_environmental_data: done --", n_scenarios, "scenarios processed",
        "(see individual scenario logs above for any skipped due to fetch failure).")

} # FETCH_FUTURE_SCENARIOS
