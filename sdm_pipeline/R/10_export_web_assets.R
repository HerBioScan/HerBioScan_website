# =====================================================
# 10: Web-ready export -- geographic bounds, species identity, metrics,
#     training occurrence points, and available future-scenario names,
#     for consumption by the website's SpeciesDistributionController/
#     sdm:publish command. The website only renders the continuous-
#     suitability raster (current or a picked future scenario), so this
#     stage only exports that layer's metadata, reading it straight from
#     Projections/<dotname>.Current.tif (08_project_current.R's output
#     layout) and Projections/<dotname>.<scenario_name>.tif
#     (09_project_future_scenarios.R's). Occurrence points are exported
#     alongside so the web map can overlay them on the raster the same
#     way 08_project_current.R's QA plot does. Additive only -- never
#     touches the analytical .tif outputs.
# =====================================================

library(terra)
library(jsonlite)

export_web_assets_one_species <- function(species) {
  slug <- species_to_slug(species)
  dotname <- species_dotname(species)
  species_dir <- file.path(DIR_OUTPUTS, slug)
  continuous_tif <- file.path(species_dir, "Projections", paste0(dotname, ".Current.tif"))
  if (!file.exists(continuous_tif)) {
    log_msg("10_export_web_assets: skipping", species, "-- missing continuous raster (run stage 08 first)")
    return(invisible(NULL))
  }

  web_dir <- file.path(species_dir, "web")
  ensure_dir(web_dir)

  cont <- rast(continuous_tif)

  ext_cont <- ext(cont)
  bounds <- list(
    west = ext_cont$xmin, south = ext_cont$ymin,
    east = ext_cont$xmax, north = ext_cont$ymax
  )
  write_json(bounds, file.path(web_dir, "bounds.json"), auto_unbox = TRUE, digits = 8)

  species_info <- list(slug = slug, binomial = gsub("_", " ", slug))
  write_json(species_info, file.path(web_dir, "species.json"), auto_unbox = TRUE)

  # Training occurrence points (post-thinning, same source 08_project_current.R's
  # QA plot reads) -- [lat, lon] pairs so the frontend can hand them straight
  # to a Leaflet CircleMarker's `center` prop without reordering.
  occ <- read_species_csv(DIR_OCC_THINNED, species)
  if (!is.null(occ)) {
    occurrence_points <- unname(as.matrix(occ[, c("decimalLatitude", "decimalLongitude")]))
    write_json(occurrence_points, file.path(web_dir, "occurrence_points.json"), digits = 6)
  }

  # Future scenarios: only listed once their continuous raster actually
  # exists (09_project_future_scenarios.R is resumable per (species,
  # scenario), so a partial run shouldn't advertise a scenario the web
  # app can't actually fetch yet).
  proj_dir <- file.path(species_dir, "Projections")
  available_scenarios <- Filter(function(i) {
    row <- FUTURE_SCENARIOS[i, ]
    scenario_name <- future_scenario_name(row$gcm, row$ssp, row$period)
    file.exists(file.path(proj_dir, paste0(dotname, ".", scenario_name, ".tif")))
  }, seq_len(nrow(FUTURE_SCENARIOS)))

  future_scenarios <- lapply(available_scenarios, function(i) {
    row <- FUTURE_SCENARIOS[i, ]
    list(scenario_name = future_scenario_name(row$gcm, row$ssp, row$period),
         gcm = row$gcm, ssp = row$ssp, period = row$period)
  })
  write_json(future_scenarios, file.path(web_dir, "future_scenarios.json"), auto_unbox = TRUE)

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

  log_msg("10_export_web_assets:", species, "-> web/ (bounds/species/metrics json,",
          length(future_scenarios), "of", nrow(FUTURE_SCENARIOS), "future scenarios available)")
}

thinning_log <- read.csv(THINNING_LOG_FILE, stringsAsFactors = FALSE)
for (species in thinning_log$species[thinning_log$modelable]) {
  export_web_assets_one_species(species)
}

log_msg("10_export_web_assets: done.")
