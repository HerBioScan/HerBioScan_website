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
# and 03c_fetch_future_environmental_data.R) ----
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
      log_msg("fetch_chelsa_subtile: ", tile_label, " fetch failed (attempt ",
              attempt, "/", max_attempts, "): ", conditionMessage(e))
      NULL
    })
    if (!is.null(r_crop)) return(r_crop)
    if (attempt < max_attempts) Sys.sleep(2)
  }
  NULL
}

# ---- Shared web-export helper (used by 09_export_web_assets.R) ----

WEB_RASTER_LAYERS <- list(
  continuous = "suitability_continuous.tif",
  binary_tss = "suitability_binary_tss.tif",
  binary_roc = "suitability_binary_roc.tif",
  binary_p10 = "suitability_binary_p10.tif",
  uncertainty = "suitability_uncertainty.tif"
)

# ---- Spatial-block CV table builder (used by 06_train_ensemble_sdm.R) ----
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
# (06_train_ensemble_sdm.R) catches and falls back to CV.strategy="random"
# for that species, logging which path was used.
build_spatial_cv_table <- function(bm_data, k = SPATIAL_CV_K) {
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

  pts_sf <- sf::st_as_sf(coords, coords = seq_len(2), crs = TARGET_CRS)
  autocor <- blockCV::cv_spatial_autocor(x = pts_sf, plot = FALSE)
  blocks <- blockCV::cv_spatial(
    x = pts_sf, k = k, size = autocor$range,
    selection = "random", iteration = 100, plot = FALSE, progress = FALSE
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
