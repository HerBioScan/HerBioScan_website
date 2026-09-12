# =====================================================
# Shared helper functions, sourced by every stage script after config.R.
# =====================================================

log_msg <- function(...) {
  cat("[", format(Sys.time(), "%H:%M:%S"), "] ", ..., "\n", sep = "")
}

species_to_slug <- function(species) {
  gsub(" ", "_", species)
}

species_epithet <- function(species) {
  sub("^\\S+\\s+", "", species)
}

# sabinaNSDM's own species-name convention (dot-separated, e.g.
# "Dipterocarpus.alatus" -- matches their example data naming such as
# Fagus.sylvatica.xy.global and biomod2's own species identifiers). Used
# only for constructing Projections/Values output filenames -- the
# underscore slug above remains this pipeline's own per-species directory
# name (outputs/<slug>/), unrelated to sabinaNSDM's file-naming.
species_dotname <- function(species) {
  gsub(" ", ".", species)
}

# Required output files for a stage where a species can be silently
# dropped (a worker error that a resumable, per-species loop swallows and
# moves on from rather than failing the whole run). Shared by
# run_pipeline.R's own per-stage completeness check and
# R/12_cleanup_biomod_folders.R's "is this species fully done" gate, so
# both work off the identical file-list definition rather than two copies
# that could drift.
required_stage_outputs <- function(step, slug, dotname) {
  switch(step,
    "R/08_project_current.R" = file.path(DIR_OUTPUTS, slug, "Projections", paste0(dotname, c(
      ".Current.tif", ".bin.TSS.tif", ".bin.ROC.tif", ".bin.P10.tif", ".EMcv.tif"
    ))),
    "R/09_project_future_scenarios.R" = {
      scenario_names <- apply(FUTURE_SCENARIOS, 1, function(r)
        future_scenario_name(r[["gcm"]], r[["ssp"]], r[["period"]]))
      as.vector(outer(scenario_names, c(".tif", ".bin.TSS.tif", ".bin.ROC.tif", ".bin.P10.tif", ".EMcv.tif"),
                       function(sc, suf) file.path(DIR_OUTPUTS, slug, "Projections", paste0(dotname, ".", sc, suf))))
    },
    stop("required_stage_outputs: unknown step '", step, "'")
  )
}

read_species_csv <- function(dir, species) {
  path <- file.path(dir, paste0(species_to_slug(species), ".csv"))
  if (!file.exists(path)) return(NULL)
  read.csv(path, stringsAsFactors = FALSE)
}

write_species_csv <- function(df, dir, species) {
  ensure_dir(dir)
  path <- file.path(dir, paste0(species_to_slug(species), ".csv"))
  write.csv(df, path, row.names = FALSE)
  invisible(path)
}

append_log_row <- function(log_path, row_df) {
  write_header <- !file.exists(log_path)
  write.table(row_df, log_path, sep = ",", row.names = FALSE,
              col.names = write_header, append = !write_header, quote = TRUE)
}

# ---- Shared tiled CHELSA fetch helpers (used by 03_fetch_environmental_data.R
# and 04_fetch_future_environmental_data.R) ----
#
# Moved here from 03_fetch_environmental_data.R unchanged so the future-
# scenario fetch stage reuses the exact same tested retry/cache-busting/
# HTTP-timeout logic instead of a second, potentially drifting copy.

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

fetch_chelsa_subtile <- function(url, sub_ext, tile_index, tile_label, max_attempts = CHELSA_TILE_MAX_ATTEMPTS) {
  # Disk-backed cache (DIR_TILE_CACHE, config.R): a tile already fetched
  # successfully in a previous run/session is read straight from disk, no
  # network involved. Keyed on the URL's own basename (unique per band/
  # scenario already) + tile_index, so this is safe to share across both
  # 03_fetch_environmental_data.R and 04_fetch_future_environmental_data.R.
  cache_path <- file.path(DIR_TILE_CACHE,
                           paste0(tools::file_path_sans_ext(basename(url)), "_tile", tile_index, ".tif"))
  if (file.exists(cache_path)) {
    cached <- tryCatch(rast(cache_path), error = function(e) NULL)
    if (!is.null(cached)) {
      log_msg("fetch_chelsa_subtile: ", tile_label, " using cached tile")
      return(cached)
    }
    log_msg("fetch_chelsa_subtile: ", tile_label, " cached tile unreadable, re-fetching")
  }

  for (attempt in seq_len(max_attempts)) {
    # GDAL's /vsicurl/ layer caches read results per exact URL string within
    # this R process -- a retry on the same URL can replay a bad cached
    # result instead of hitting the network again. A harmless cache-busting
    # query param (ignored by the object store) forces a genuinely fresh read
    # -- but only added from the second attempt on: the first attempt has
    # nothing to bust yet (GDAL hasn't cached anything for this URL in this
    # process before), and appending an always-unique query string to every
    # single request defeats GDAL's own /vsicurl/ caching even for the
    # common case where a tile succeeds on attempt 1.
    # Must be built from URL-safe characters only: tile_label (used for logs)
    # contains "[", "]", "/" which GDAL's URL parsing doesn't handle unencoded
    # and previously caused an instant "file does not exist" instead of a
    # real request -- use the plain numeric tile_index here instead.
    vsi_url <- if (attempt == 1) {
      paste0("/vsicurl/", url)
    } else {
      paste0("/vsicurl/", url, "?_retry=", tile_index, "-", attempt, "-", as.integer(Sys.time()))
    }
    r_crop <- tryCatch({
      crop(rast(vsi_url), sub_ext)
    }, error = function(e) {
      log_msg("fetch_chelsa_subtile: ", tile_label, " fetch failed (attempt ",
              attempt, "/", max_attempts, "): ", conditionMessage(e))
      NULL
    })
    if (!is.null(r_crop)) {
      ensure_dir(DIR_TILE_CACHE)
      writeRaster(r_crop, cache_path, overwrite = TRUE)
      return(r_crop)
    }
    if (attempt < max_attempts) Sys.sleep(2)
  }
  NULL
}

# ---- Spatial-block CV table builder (used by 07_train_ensemble_sdm.R) ----
#
# Builds a CV.user.table for BIOMOD_Modeling(CV.strategy="user.defined"),
# with fold assignment coming from blockCV::cv_spatial() (autocorrelation-
# ranged blocks) rather than biomod2's own plain 2x2 "block" strategy --
# mirroring the mechanism sabinaNSDM itself documents for its spatialCV
# parameter (RegionalModel.R:19-20, 64-65: "spatial folds are built with
# blockCV::cv_spatial with random selection and 100 iteration").
#
# CV.user.table's exact row/column alignment when PA.nb.rep > 1 is not
# fully documented by biomod2 (columns follow a "_PAx_RUNy" naming
# convention tied to which pseudo-absence replicate each row belongs to).
# Rather than hand-deriving that structure -- risking a silently-wrong
# table -- this generates a correctly-shaped/named template via biomod2's
# own bm_CrossValidation(strategy="random") first (which biomod2
# guarantees is internally consistent with bm_data), then only replaces
# the TRUE/FALSE calibration pattern inside it with blockCV's spatial
# folds, preserving whatever NA/exclusion pattern the template already
# has for rows outside a given PA replicate.
#
# Any failure here (autocorrelation-range estimation failing, or a
# blockCV fold ending up without both presences and absences -- the same
# check blockCV itself documents) is raised as a condition the caller
# (07_train_ensemble_sdm.R) catches and falls back to CV.strategy="random"
# for that species, logging which path was used.
#
# blockCV::cv_spatial_autocor() hard-requires a `column` argument naming
# the response column in `x` whenever point data (rather than a raster)
# is passed -- confirmed by inspecting the installed package's source,
# after an earlier version of this function (passing bare coordinates
# with no column) failed identically for every species with "When 'x' is
# provided, 'column' must also be provided.". Building an explicit "pa"
# column and passing it through, plus the predictor raster as `r` and a
# `deg_to_metre` conversion (this pipeline's TARGET_CRS is always lon/lat),
# mirrors sabinaNSDM's own call exactly -- see geoSABINA/sabinaNSDM's
# R/GeneralModel.R:161-192 (master branch) for the source of this pattern.
build_spatial_cv_table <- function(bm_data, predictors, k = SPATIAL_CV_K) {
  template <- biomod2::bm_CrossValidation(
    bm.format = bm_data, strategy = "random", nb.rep = k, perc = 0.8
  )

  coords <- bm_data@coord
  if (nrow(coords) != nrow(template)) {
    stop("build_spatial_cv_table: bm_data@coord row count (", nrow(coords),
         ") does not match bm_CrossValidation template row count (",
         nrow(template), ") -- refusing to build a table that can't be ",
         "trusted to align with bm_data's rows.")
  }

  # bm_data@data.species is 1 for presence rows, NA for the reused
  # background pool (see 07_train_ensemble_sdm.R's resp_var construction) --
  # replace NA with 0 to get blockCV's expected binary presence/background
  # column, same as sabinaNSDM's `occ <- replace(myResp, is.na(myResp), 0)`.
  pa <- ifelse(is.na(bm_data@data.species), 0, bm_data@data.species)
  pa_df <- data.frame(x = coords[, 1], y = coords[, 2], pa = pa)
  pts_sf <- sf::st_as_sf(pa_df, coords = c("x", "y"), crs = TARGET_CRS)

  m_per_deg <- 111325 * cos(stats::median(coords[, 2], na.rm = TRUE) * pi / 180)

  autocor <- blockCV::cv_spatial_autocor(
    x = pts_sf, column = "pa", deg_to_metre = m_per_deg,
    plot = FALSE, progress = FALSE
  )
  blocks <- blockCV::cv_spatial(
    x = pts_sf, column = "pa", r = predictors, k = k, size = autocor$range,
    selection = "random", iteration = 100, biomod2 = TRUE,
    deg_to_metre = m_per_deg, plot = FALSE, progress = FALSE, report = FALSE
  )
  fold_id <- blocks$folds_ids

  for (j in seq_len(ncol(template))) {
    eligible <- !is.na(template[, j])
    # Column j = one held-out spatial block: rows whose fold_id matches
    # this column's held-out block are validation (FALSE), every other
    # eligible row is calibration (TRUE). Only the boolean pattern is
    # replaced -- eligibility (which rows belong to this PA
    # replicate/run) comes entirely from the biomod2-generated template.
    held_out_block <- ((j - 1) %% k) + 1
    template[eligible, j] <- fold_id[eligible] != held_out_block
  }

  template
}
