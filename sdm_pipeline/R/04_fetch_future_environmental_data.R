# =====================================================
# 04: Fetch future-climate (CHELSA v2.1 CMIP6) predictor layers for the
#     SE Asia study extent -- one per (GCM, SSP, period) scenario in
#     FUTURE_SCENARIOS (config.R), 45 scenarios (5 GCMs x 3 SSPs x 3
#     periods: 2011-2040, 2041-2070, 2071-2100). Fetched in parallel, one
#     scenario per worker -- see fetch_one_scenario() below.
#
#     Data-fetch only. The actual future-scenario projection stage that
#     consumes this data (BIOMOD_EnsembleForecasting on already-trained
#     models, mirroring sabinaNSDM's own new.env/Scenarios mechanism,
#     GeneralModel.R:372-422) is stage 09_project_future_scenarios.R.
#
#     Unconditional, same as 03_fetch_environmental_data.R's own
#     current-climate fetch -- even at 15 scenarios x 19 bands this is a
#     genuinely large, multi-hour-plus fetch with many GB of output, but
#     it's part of every routine pipeline run rather than gated behind an
#     opt-in flag.
#
#     Each scenario's disk-backed sub-tile cache (DIR_TILE_CACHE,
#     shared with 03 via fetch_chelsa_subtile()) is deleted right after
#     that scenario's assembled predictors_future_full.tif is written
#     successfully -- across 15 scenarios x 19 bands x 9 tiles the cache
#     would otherwise retain everything (many GB) for the entire fetch,
#     when a completed scenario's tiles are never read again. A scenario
#     that fails or is still in progress keeps its cached tiles, so a
#     resumed fetch doesn't re-download what it already has.
#
#     Reuses split_extent()/fetch_chelsa_subtile() from R/utils.R --
#     the exact same tiled /vsicurl/ retry logic 03_fetch_environmental_
#     data.R uses for current climate, not a second copy.
#
#     No WorldClim fallback: WorldClim doesn't provide equivalent CMIP6
#     future layers. A scenario that fails after CHELSA retries is
#     logged and skipped, not aborting the other scenarios -- one bad
#     scenario shouldn't cost the whole fetch.
#
#     Resumable per scenario (skip and log if that scenario's output
#     already exists) -- given the scale, this is expected to run across
#     multiple sessions, not complete in one sitting.
# =====================================================

library(terra)

# Same HTTP-layer hardening as 03_fetch_environmental_data.R -- see that
# file's header comment for the full reasoning (truncated-response
# caching, stalled-transfer timeouts). Repeated here rather than assumed
# already-set so this stage is runnable/resumable independently of 03.
Sys.setenv(
  GDAL_HTTP_MAX_RETRY = "3",
  GDAL_HTTP_RETRY_DELAY = "5",
  GDAL_HTTP_TIMEOUT = "120",
  GDAL_HTTP_LOW_SPEED_LIMIT = "1024",
  GDAL_HTTP_LOW_SPEED_TIME = "60",
  # See 03_fetch_environmental_data.R's matching Sys.setenv() block for why
  # these two were added (SERIAL avoids corrupt data from concurrent range
  # requests observed on this object store; disabling TCP keepalive avoids a
  # stalled-but-still-open connection hanging a fetch for many minutes).
  GDAL_HTTP_MULTIRANGE = "SERIAL",
  GDAL_HTTP_TCP_KEEPALIVE = "NO"
)

# Bounds GDAL's own C-level block cache and pushes terra to spill to disk
# rather than holding whole rasters in memory -- added 2026-09-05 after this
# stage's system-wide RAM spiked to 93.6% (Rscript RSS ~51GB) and got killed
# by ram_safety_monitor.ps1 right after fetching scenario 3's 19th bio band,
# almost certainly inside project()'s reprojection of the full 23-layer
# stack below. Same fix already validated for 08_project_current.R's
# BIOMOD_EnsembleForecasting() memory spikes -- see that file's comment for
# the full investigation. Set at file scope (not inside a per-species
# worker function) since this stage runs single-process, never under
# run_per_species()'s PSOCK cluster.
Sys.setenv(GDAL_CACHEMAX = "512")
terra::terraOptions(memfrac = 0.2, todisk = TRUE)

ensure_dir(DIR_ENV_FUTURE)

# Parallelized per scenario (added 2026-09-20): the fetch is network-bound
# (~14-20 s per sub-tile, ~50 min per scenario serially -- ~24 h for 30
# scenarios), so independent scenarios are fetched concurrently via
# run_parallel() (R/parallel_utils.R). Worker count comes from N_WORKERS
# (SDM_N_WORKERS) -- a handful (e.g. 6) is enough; more just adds RAM/
# bandwidth pressure. Everything the worker needs is defined INSIDE
# fetch_one_scenario(): a PSOCK worker is a fresh process, so file-level
# helpers and SpatRaster objects (soil layers) can't be captured from here.
fetch_one_scenario <- function(task) {
  library(terra)

  Sys.setenv(
    GDAL_HTTP_MAX_RETRY = "3", GDAL_HTTP_RETRY_DELAY = "5",
    GDAL_HTTP_TIMEOUT = "120", GDAL_HTTP_LOW_SPEED_LIMIT = "1024",
    GDAL_HTTP_LOW_SPEED_TIME = "60", GDAL_HTTP_MULTIRANGE = "SERIAL",
    GDAL_HTTP_TCP_KEEPALIVE = "NO", GDAL_CACHEMAX = "512"
  )
  terra::terraOptions(memfrac = 0.2, todisk = TRUE)

  chelsa_future_url <- function(bio_num, gcm, ssp, period) {
    sprintf(
      "%s/%s/%s/%s/bio/CHELSA_bio%d_%s_%s_%s_V.2.1.tif",
      CHELSA_FUTURE_BASE_URL, period, gcm, ssp, bio_num, period, tolower(gcm), ssp
    )
  }

  fetch_future_band <- function(i, gcm, ssp, period, max_attempts = CHELSA_TILE_MAX_ATTEMPTS) {
    url <- chelsa_future_url(i, gcm, ssp, period)
    sub_exts <- split_extent(STUDY_EXTENT, CHELSA_TILE_GRID[1], CHELSA_TILE_GRID[2])
    n_tiles <- length(sub_exts)
    tiles <- vector("list", n_tiles)
    for (t in seq_len(n_tiles)) {
      tile_label <- sprintf("bio%d[tile %d/%d]", i, t, n_tiles)
      # Via a plain variable, not `tiles[[t]] <- ...` directly: assigning NULL
      # with [[<- removes the element and corrupts indexing (see git history
      # of this file's original serial version).
      fetched <- fetch_chelsa_subtile(url, sub_exts[[t]], t, tile_label, max_attempts)
      if (is.null(fetched)) {
        log_msg("04_fetch_future_environmental_data: bio", i, " tile ", t, "/", n_tiles,
                " failed after retries")
        return(NULL)
      }
      tiles[[t]] <- fetched
      log_msg("04_fetch_future_environmental_data: bio", i, " tile ", t, "/", n_tiles, " done")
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

  s <- task$s
  n_scenarios <- nrow(FUTURE_SCENARIOS)
  gcm <- task$gcm; ssp <- task$ssp; period <- task$period
  scenario_name <- future_scenario_name(gcm, ssp, period)
  scenario_dir <- file.path(DIR_ENV_FUTURE, scenario_name)
  out_path <- file.path(scenario_dir, "predictors_future_full.tif")

  if (file.exists(out_path)) {
    log_msg("04_fetch_future_environmental_data: scenario", s, "of", n_scenarios,
            "(", scenario_name, ") -- already fetched, skipping")
    return(invisible(NULL))
  }

  log_msg("04_fetch_future_environmental_data: scenario", s, "of", n_scenarios,
          "(", scenario_name, ") -- fetching", CHELSA_N_BIOVARS, "bio bands")

  bio_layers <- tryCatch(fetch_future_scenario(gcm, ssp, period), error = function(e) {
    log_msg("04_fetch_future_environmental_data: scenario", s, "(", scenario_name,
            ") failed:", conditionMessage(e))
    NULL
  })

  if (is.null(bio_layers) || nlyr(bio_layers) < CHELSA_N_BIOVARS) {
    log_msg("04_fetch_future_environmental_data: scenario", s, "(", scenario_name,
            ") incomplete after retries -- skipping this scenario, continuing with the rest")
    return(invisible(NULL))
  }

  # Soil doesn't vary by climate scenario -- reused from the current-climate
  # predictors (loaded per worker; a SpatRaster can't cross the PSOCK boundary).
  soil_layers <- rast(file.path(DIR_ENV, "predictors_full.tif"))[[c("phh2o", "nitrogen", "sand", "soc")]]
  predictors_future <- c(bio_layers, soil_layers)
  predictors_future <- project(predictors_future, TARGET_CRS)

  ensure_dir(scenario_dir)
  # Written to a temp name then renamed, so a killed worker can never leave a
  # truncated predictors_future_full.tif that the resume check would trust.
  tmp_path <- paste0(out_path, ".partial.tif")
  writeRaster(predictors_future, tmp_path, overwrite = TRUE)
  file.rename(tmp_path, out_path)

  log_msg("04_fetch_future_environmental_data: scenario", s, "of", n_scenarios,
          "(", scenario_name, ") -- done,", nlyr(predictors_future), "layers written")

  # Cache cleanup only on confirmed success -- see the original comment in
  # this file's header. Pattern mirrors fetch_chelsa_subtile()'s cache_path.
  cached_files <- Sys.glob(file.path(DIR_TILE_CACHE,
                            sprintf("CHELSA_bio*_%s_%s_%s_V.2.1_tile*.tif",
                                    period, tolower(gcm), ssp)))
  if (length(cached_files) > 0) {
    unlink(cached_files)
    log_msg("04_fetch_future_environmental_data: scenario", s, "(", scenario_name,
            ") -- removed", length(cached_files), "cached sub-tiles from", DIR_TILE_CACHE)
  }
  terra::tmpFiles(remove = TRUE)
  invisible(NULL)
}

n_scenarios <- nrow(FUTURE_SCENARIOS)
tasks <- lapply(seq_len(n_scenarios), function(s) {
  list(s = s, gcm = FUTURE_SCENARIOS$gcm[s], ssp = FUTURE_SCENARIOS$ssp[s],
       period = FUTURE_SCENARIOS$period[s])
})
# Already-fetched scenarios need no worker at all -- skip them here so a
# resumed run doesn't spin up a cluster just to log "already fetched".
tasks <- Filter(function(t) {
  !file.exists(file.path(DIR_ENV_FUTURE, future_scenario_name(t$gcm, t$ssp, t$period),
                          "predictors_future_full.tif"))
}, tasks)
log_msg("04_fetch_future_environmental_data:", length(tasks), "of", n_scenarios,
        "scenarios still to fetch (", n_scenarios - length(tasks), "already on disk )")

if (length(tasks) > 0) {
  invisible(run_parallel(tasks, fetch_one_scenario, stage_name = "04_fetch_future_environmental_data",
                          task_label = function(t) future_scenario_name(t$gcm, t$ssp, t$period)))
}

log_msg("04_fetch_future_environmental_data: done --", n_scenarios, "scenarios processed",
        "(see individual scenario logs above for any skipped due to fetch failure).")
