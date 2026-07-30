# =====================================================
# 00: Verify all required packages are installed and loadable
#     before running the (potentially long) pipeline.
# =====================================================

REQUIRED_PACKAGES <- c(
  "terra", "sf", "usdm", "dplyr", "readr",
  "CoordinateCleaner", "geodata", "rnaturalearth", "rnaturalearthdata",
  "biomod2", "randomForest", "R.utils", "gbm",
  "ggplot2", "covsel"
)

missing_pkgs <- REQUIRED_PACKAGES[!sapply(REQUIRED_PACKAGES, requireNamespace, quietly = TRUE)]

if (length(missing_pkgs) > 0) {
  stop("Missing required packages: ", paste(missing_pkgs, collapse = ", "),
       ". Run install_packages.R first.")
}

log_msg("00_setup_check: all", length(REQUIRED_PACKAGES), "required packages are installed.")
