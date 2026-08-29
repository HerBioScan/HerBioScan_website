# =====================================================
# Install all packages required by the pipeline.
# =====================================================

user_lib <- Sys.getenv("R_LIBS_USER")
if (nzchar(user_lib) && !dir.exists(user_lib)) {
  dir.create(user_lib, recursive = TRUE)
}

cran_pkgs <- c(
  "terra", "sf", "dplyr", "readr",
  "CoordinateCleaner", "geodata", "rnaturalearth", "rnaturalearthdata",
  "biomod2", "randomForest", "R.utils", "gbm", "gam",
  "ggplot2", "pbapply", "remotes",
  # blockCV: spatial-block cross-validation, mirroring sabinaNSDM's own
  # spatialCV mechanism (RegionalModel.R, built on blockCV::cv_spatial) --
  # see R/utils.R's build_spatial_cv_table().
  "blockCV"
)

installed <- rownames(installed.packages())
to_install <- setdiff(cran_pkgs, installed)
if (length(to_install) > 0) {
  install.packages(to_install, repos = "https://cloud.r-project.org")
}

if (!"covsel" %in% rownames(installed.packages())) {
  remotes::install_github("N-SDM/covsel", upgrade = "never")
}

cat("All packages installed.\n")
