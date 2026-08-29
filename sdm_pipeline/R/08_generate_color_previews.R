# =====================================================
# 08: Colored PNG previews of the raster outputs.
#     The .tif outputs are single-band numeric rasters (0-1 continuous,
#     0/1 binary, or CV) -- a plain image viewer renders those as
#     grayscale since there's no color ramp stored in the file. This
#     stage renders a colored PNG per raster for quick viewing, without
#     touching the analytical .tif files themselves.
# =====================================================

library(terra)

generate_species_previews <- function(species_slug) {
  species_dir <- file.path(DIR_OUTPUTS, species_slug)
  required <- c("suitability_continuous.tif", "suitability_binary_tss.tif",
                "suitability_binary_roc.tif", "suitability_binary_p10.tif",
                "suitability_uncertainty.tif")
  if (!all(file.exists(file.path(species_dir, required)))) {
    log_msg("08_generate_color_previews: skipping", species_slug, "-- missing raster outputs")
    return(invisible(NULL))
  }

  preview_dir <- file.path(species_dir, "previews")
  ensure_dir(preview_dir)

  species_label <- gsub("_", " ", species_slug)

  cont <- rast(file.path(species_dir, "suitability_continuous.tif"))
  tss  <- rast(file.path(species_dir, "suitability_binary_tss.tif"))
  roc  <- rast(file.path(species_dir, "suitability_binary_roc.tif"))
  p10  <- rast(file.path(species_dir, "suitability_binary_p10.tif"))
  cv   <- rast(file.path(species_dir, "suitability_uncertainty.tif"))

  png(file.path(preview_dir, "suitability_continuous.png"), width = 1400, height = 1100, res = 150)
  plot(cont, col = hcl.colors(100, "Viridis"), range = c(0, 1),
       main = paste(species_label, "- Continuous Suitability"))
  dev.off()

  binary_cat <- function(r) {
    r <- as.factor(r)
    levels(r) <- data.frame(value = c(0, 1), label = c("Unsuitable", "Suitable"))
    r
  }

  png(file.path(preview_dir, "suitability_binary_tss.png"), width = 1400, height = 1100, res = 150)
  plot(binary_cat(tss), col = c("grey85", "forestgreen"),
       main = paste(species_label, "- Binary Suitability (TSS threshold)"))
  dev.off()

  png(file.path(preview_dir, "suitability_binary_roc.png"), width = 1400, height = 1100, res = 150)
  plot(binary_cat(roc), col = c("grey85", "forestgreen"),
       main = paste(species_label, "- Binary Suitability (ROC threshold)"))
  dev.off()

  png(file.path(preview_dir, "suitability_binary_p10.png"), width = 1400, height = 1100, res = 150)
  plot(binary_cat(p10), col = c("grey85", "forestgreen"),
       main = paste(species_label, "- Binary Suitability (P10 threshold)"))
  dev.off()

  png(file.path(preview_dir, "suitability_uncertainty.png"), width = 1400, height = 1100, res = 150)
  plot(cv, col = hcl.colors(100, "Inferno", rev = TRUE),
       main = paste(species_label, "- Uncertainty (Coefficient of Variation)"))
  dev.off()

  log_msg("08_generate_color_previews:", species_label, "-> 5 PNGs written to", preview_dir)
}

species_dirs <- list.dirs(DIR_OUTPUTS, full.names = FALSE, recursive = FALSE)
for (slug in species_dirs) {
  generate_species_previews(slug)
}

log_msg("08_generate_color_previews: done.")
