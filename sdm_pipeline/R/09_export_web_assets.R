# =====================================================
# 09: Web-ready export -- geographic bounds, species identity, and
#     metrics, for consumption by the website's
#     SpeciesDistributionController/sdm:publish command. The website
#     renders the analytical .tif rasters directly (client-side GeoTIFF),
#     so this stage only needs to export their metadata, not a colorized
#     image. Additive only -- never touches the analytical .tif outputs.
# =====================================================

library(terra)
library(jsonlite)

export_web_assets_one_species <- function(species) {
  slug <- species_to_slug(species)
  species_dir <- file.path(DIR_OUTPUTS, slug)
  required <- unlist(WEB_RASTER_LAYERS, use.names = FALSE)
  if (!all(file.exists(file.path(species_dir, required)))) {
    log_msg("09_export_web_assets: skipping", species, "-- missing raster outputs")
    return(invisible(NULL))
  }

  web_dir <- file.path(species_dir, "web")
  ensure_dir(web_dir)

  cont <- rast(file.path(species_dir, WEB_RASTER_LAYERS$continuous))

  ext_cont <- ext(cont)
  bounds <- list(
    west = ext_cont$xmin, south = ext_cont$ymin,
    east = ext_cont$xmax, north = ext_cont$ymax
  )
  write_json(bounds, file.path(web_dir, "bounds.json"), auto_unbox = TRUE, digits = 8)

  species_info <- list(slug = slug, binomial = gsub("_", " ", slug))
  write_json(species_info, file.path(web_dir, "species.json"), auto_unbox = TRUE)

  summary_path <- file.path(DIR_OUTPUTS, "summary_metrics_all_species.csv")
  ensemble_metrics <- NULL
  if (file.exists(summary_path)) {
    summary_df <- read.csv(summary_path, stringsAsFactors = FALSE)
    row <- summary_df[summary_df$species == species, ]
    if (nrow(row) == 1) ensemble_metrics <- as.list(row)
  }

  eval_path <- file.path(species_dir, "evaluation_metrics.csv")
  varimp_path <- file.path(species_dir, "variable_importance.csv")
  metrics <- list(
    ensemble = ensemble_metrics,
    per_algorithm = if (file.exists(eval_path)) {
      eval_df <- read.csv(eval_path, stringsAsFactors = FALSE)
      lapply(seq_len(nrow(eval_df)), function(i) as.list(eval_df[i, ]))
    } else NULL,
    variable_importance = if (file.exists(varimp_path)) {
      df <- read.csv(varimp_path, stringsAsFactors = FALSE)
      setNames(as.list(df$mean_importance), df$expl.var)
    } else NULL
  )
  write_json(metrics, file.path(web_dir, "metrics.json"), auto_unbox = TRUE, digits = 6, na = "null")

  log_msg("09_export_web_assets:", species, "-> web/ (bounds/species/metrics json)")
}

thinning_log <- read.csv(THINNING_LOG_FILE, stringsAsFactors = FALSE)
for (species in thinning_log$species[thinning_log$modelable]) {
  export_web_assets_one_species(species)
}

log_msg("09_export_web_assets: done.")
