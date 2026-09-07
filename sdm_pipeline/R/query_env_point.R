# =====================================================
# Ad-hoc point query: climatic + edaphic conditions at a single lon/lat,
# for the website's "click anywhere on the map" feature
# (app/Http/Controllers/EnvironmentalConditionController.php ->
# speciesdistribution.tsx's side panel). Invoked per-request, not part of
# run_pipeline.R's stage list:
#   Rscript R/query_env_point.R <lng> <lat>
#
# Reads data/env/predictors_full.tif (the shared current-climate + soil
# stack from stage 03/05, not a per-species selected subset) so the query
# works the same regardless of which species is selected on the page.
# Prints a single JSON object {code: value, ...} to stdout -- or
# {"error": "..."} if the point falls outside the raster's extent/study
# area (e.g. open ocean).
# =====================================================

source("config.R")
source("R/utils.R")

suppressPackageStartupMessages(library(terra))
suppressPackageStartupMessages(library(jsonlite))

fail <- function(message) {
  cat(toJSON(list(error = message), auto_unbox = TRUE))
  quit(status = 0)
}

args <- commandArgs(trailingOnly = TRUE)
if (length(args) < 2) fail("Usage: query_env_point.R <lng> <lat>")

lng <- suppressWarnings(as.numeric(args[1]))
lat <- suppressWarnings(as.numeric(args[2]))
if (is.na(lng) || is.na(lat)) fail("lng/lat must be numeric.")

# Matches EnvironmentalConditionController::VARIABLE_META -- the fixed set
# of variables the UI labels/units are defined for.
VARIABLES <- c("bio2", "bio4", "bio10", "bio16", "bio18", "bio19", "soc", "sand", "nitrogen")

predictors_path <- file.path(DIR_ENV, "predictors_full.tif")
if (!file.exists(predictors_path)) fail("predictors_full.tif not found -- run stage 03 first.")

r <- rast(predictors_path)
pt <- vect(data.frame(lon = lng, lat = lat), geom = c("lon", "lat"), crs = TARGET_CRS)
row <- extract(r[[VARIABLES]], pt)[1, VARIABLES, drop = FALSE]

if (all(is.na(row))) fail("No environmental data at this location (outside the study area).")

cat(toJSON(as.list(row), auto_unbox = TRUE, digits = 4, na = "null"))
