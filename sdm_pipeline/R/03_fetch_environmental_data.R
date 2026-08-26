# =====================================================
# 03: Fetch environmental predictor layers for the SE Asia
#     study extent.
#     Primary: CHELSA v2.1 bioclim (19 vars), read via /vsicurl/
#     windowed GDAL reads so only the study-extent tile window
#     is downloaded, not the full global raster.
#     Fallback (explicit, logged, never silent): WorldClim 2.1
#     via geodata::worldclim_global(), used only if CHELSA's
#     remote /vsicurl/ reads fail.
#     Required: SoilGrids edaphic variables (pH, nitrogen, sand,
#     organic carbon) via geodata::soil_world() -- this is exactly
#     the variable set geoSABINA/database's own 01_soilgrids.R
#     fetches, which has no skip-on-failure path either; retried
#     once, and the pipeline aborts (not silently proceeds without
#     edaphic variables) if it still fails.
# =====================================================

library(terra)
library(geodata)

# GDAL's HTTP layer defaults to 0 retries -- a truncated /vsicurl/ response is
# accepted as "successful" and can leave bad data in GDAL's byte-range cache
# for that URL, so the R-level retries below can end up replaying already-bad
# cached data instead of a fresh request. Retrying at the HTTP layer lets curl
# itself catch a truncated response before GDAL ever sees it as done.
#
# GDAL_HTTP_TIMEOUT only bounds the initial connect -- a connection that opens
# fine and then just stops delivering bytes (server hiccup, proxy drop) has no
# default timeout at all, so a stalled transfer hangs forever inside a single
# crop(rast(vsi_url), ...) call and never reaches the R-level retry loop below.
# LOW_SPEED_LIMIT/TIME make curl abort once throughput drops under 1KB/s for
# 60s straight, so a genuine stall surfaces as an error the retry loop can act
# on instead of hanging the whole pipeline indefinitely (confirmed: a run sat
# "Not Responding" for 19+ min on one sub-tile with ~0 CPU used before this
# was added).
Sys.setenv(
  GDAL_HTTP_MAX_RETRY = "3",
  GDAL_HTTP_RETRY_DELAY = "5",
  GDAL_HTTP_TIMEOUT = "120",
  GDAL_HTTP_LOW_SPEED_LIMIT = "1024",
  GDAL_HTTP_LOW_SPEED_TIME = "60"
)

ensure_dir(DIR_ENV)

predictors_full_path <- file.path(DIR_ENV, "predictors_full.tif")

# run_pipeline.R source()s every stage into the same top-level session, so a
# skip here must fall through to the end of the script (quit()/stop() would
# kill the whole orchestrator, not just this stage) -- the rest of the fetch
# logic is wrapped in run_fetch() below and only called when needed.
run_fetch <- function() {

study_ext <- ext(STUDY_EXTENT["xmin"], STUDY_EXTENT["xmax"],
                  STUDY_EXTENT["ymin"], STUDY_EXTENT["ymax"])

# Splits a bounding-box vector (named xmin/xmax/ymin/ymax, e.g. STUDY_EXTENT)
# into an n_cols x n_rows grid of terra extents.
split_extent <- function(bounds, n_cols, n_rows) {
  xseq <- seq(bounds["xmin"], bounds["xmax"], length.out = n_cols + 1)
  yseq <- seq(bounds["ymin"], bounds["ymax"], length.out = n_rows + 1)
  tiles <- vector("list", n_cols * n_rows)
  k <- 1
  for (r in seq_len(n_rows)) {
    for (c in seq_len(n_cols)) {
      tiles[[k]] <- ext(xseq[c], xseq[c + 1], yseq[r], yseq[r + 1])
      k <- k + 1
    }
  }
  tiles
}

fetch_chelsa_subtile <- function(url, sub_ext, tile_index, tile_label, max_attempts = 2) {
  for (attempt in seq_len(max_attempts)) {
    # GDAL's /vsicurl/ layer caches read results per exact URL string within
    # this R process -- a plain retry on the same URL can replay a bad cached
    # result instead of hitting the network again. A harmless cache-busting
    # query param (ignored by the object store) forces a genuinely fresh read.
    # Must be built from URL-safe characters only: tile_label (used for logs)
    # contains "[", "]", "/" which GDAL's URL parsing doesn't handle unencoded
    # and previously caused an instant "file does not exist" instead of a
    # real request -- use the plain numeric tile_index here instead.
    vsi_url <- paste0("/vsicurl/", url, "?_retry=", tile_index, "-", attempt, "-", as.integer(Sys.time()))
    r_crop <- tryCatch({
      crop(rast(vsi_url), sub_ext)
    }, error = function(e) {
      log_msg("03_fetch_environmental_data: CHELSA ", tile_label, " fetch failed (attempt ",
              attempt, "/", max_attempts, "): ", conditionMessage(e))
      NULL
    })
    if (!is.null(r_crop)) return(r_crop)
    if (attempt < max_attempts) Sys.sleep(2)
  }
  NULL
}

# Fetches one CHELSA band as a grid of smaller sub-tiles (CHELSA_TILE_GRID)
# rather than one huge windowed read -- a mid-transfer blip on a slow/
# unstable connection then only costs one sub-tile's time to retry, not the
# whole band's (which was taking 30-70+ minutes end to end in practice).
fetch_chelsa_band <- function(i, max_attempts = 2) {
  url <- sprintf("%s/CHELSA_bio%d_1981-2010_V.2.1.tif", CHELSA_BASE_URL, i)
  sub_exts <- split_extent(STUDY_EXTENT, CHELSA_TILE_GRID[1], CHELSA_TILE_GRID[2])
  n_tiles <- length(sub_exts)

  tiles <- vector("list", n_tiles)
  for (t in seq_len(n_tiles)) {
    tile_label <- sprintf("bio%d[tile %d/%d]", i, t, n_tiles)
    tiles[[t]] <- fetch_chelsa_subtile(url, sub_exts[[t]], t, tile_label, max_attempts)
    if (is.null(tiles[[t]])) {
      log_msg("03_fetch_environmental_data: CHELSA bio", i, " tile ", t, "/", n_tiles,
              " failed after retries")
      return(NULL)
    }
    log_msg("03_fetch_environmental_data: CHELSA bio", i, " tile ", t, "/", n_tiles, " done")
  }

  if (n_tiles == 1) tiles[[1]] else do.call(terra::merge, tiles)
}

fetch_chelsa <- function() {
  layers <- vector("list", CHELSA_N_BIOVARS)
  for (i in seq_len(CHELSA_N_BIOVARS)) {
    r_crop <- fetch_chelsa_band(i)
    if (is.null(r_crop)) {
      log_msg("03_fetch_environmental_data: CHELSA bio", i,
              " failed after retries, aborting CHELSA fetch")
      return(NULL)
    }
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

# ---- SoilGrids edaphic variables (required -- see header comment) ----
soil_vars <- c("phh2o", "nitrogen", "sand", "soc")

fetch_soilgrids <- function() {
  soil <- soil_world(var = soil_vars, depth = 5, stat = "mean", path = tempdir())
  soil_crop <- crop(soil, study_ext)
  soil_proj <- project(soil_crop, predictors)
  names(soil_proj) <- soil_vars
  soil_proj
}

soil_layers <- tryCatch(fetch_soilgrids(), error = function(e) {
  log_msg("03_fetch_environmental_data: SoilGrids fetch failed (attempt 1):",
          conditionMessage(e), "-- retrying")
  NULL
})
if (is.null(soil_layers)) {
  soil_layers <- tryCatch(fetch_soilgrids(), error = function(e) {
    log_msg("03_fetch_environmental_data: SoilGrids fetch failed (attempt 2):", conditionMessage(e))
    NULL
  })
}
if (is.null(soil_layers)) {
  stop("03_fetch_environmental_data: SoilGrids fetch failed after retry -- edaphic ",
       "variables are required (matching geoSABINA/database's own fetching code, ",
       "not optional). Aborting.")
}

predictors <- c(predictors, soil_layers)

predictors <- project(predictors, TARGET_CRS)

writeRaster(predictors, file.path(DIR_ENV, "predictors_full.tif"), overwrite = TRUE)
writeLines(source_used, file.path(DIR_ENV, "source_used.txt"))

log_msg("03_fetch_environmental_data: done. Source used:", source_used,
        "--", nlyr(predictors), "layers written to predictors_full.tif")

} # run_fetch()

if (file.exists(predictors_full_path)) {
  log_msg("03_fetch_environmental_data: predictors_full.tif already exists -- skipping fetch",
          "(source:", if (file.exists(file.path(DIR_ENV, "source_used.txt")))
            readLines(file.path(DIR_ENV, "source_used.txt"), n = 1) else "unknown", ")")
} else {
  run_fetch()
}
