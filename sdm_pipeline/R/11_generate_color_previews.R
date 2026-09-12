# =====================================================
# 11: Colored PNG previews of the raster outputs.
#     The .tif outputs are single-band numeric rasters (0-1 continuous,
#     0/1 binary, or CV) -- a plain image viewer renders those as
#     grayscale since there's no color ramp stored in the file. This
#     stage renders a colored PNG per raster for quick viewing, without
#     touching the analytical .tif files themselves. Covers both the
#     current-climate projection (08) and every available future scenario
#     (09) -- same 5-PNG treatment for each, for QA parity between them.
# =====================================================

library(terra)

binary_cat <- function(r) {
  r <- as.factor(r)
  levels(r) <- data.frame(value = c(0, 1), label = c("Unsuitable", "Suitable"))
  r
}

# Renders the same 5-PNG set (continuous/TSS/ROC/P10/uncertainty) for one
# raster group, whichever period it belongs to -- shared by both the
# current-climate call and each future-scenario call below so the two stay
# visually identical apart from title/filename.
render_preview_set <- function(preview_dir, file_prefix, title_label, cont, tss, roc, p10, cv) {
  png(file.path(preview_dir, paste0(file_prefix, "continuous.png")), width = 1400, height = 1100, res = 150)
  plot(cont, col = hcl.colors(100, "Viridis"), range = c(0, 1),
       main = paste(title_label, "- Continuous Suitability"))
  dev.off()

  png(file.path(preview_dir, paste0(file_prefix, "binary_tss.png")), width = 1400, height = 1100, res = 150)
  plot(binary_cat(tss), col = c("grey85", "forestgreen"),
       main = paste(title_label, "- Binary Suitability (TSS threshold)"))
  dev.off()

  png(file.path(preview_dir, paste0(file_prefix, "binary_roc.png")), width = 1400, height = 1100, res = 150)
  plot(binary_cat(roc), col = c("grey85", "forestgreen"),
       main = paste(title_label, "- Binary Suitability (ROC threshold)"))
  dev.off()

  png(file.path(preview_dir, paste0(file_prefix, "binary_p10.png")), width = 1400, height = 1100, res = 150)
  plot(binary_cat(p10), col = c("grey85", "forestgreen"),
       main = paste(title_label, "- Binary Suitability (P10 threshold)"))
  dev.off()

  png(file.path(preview_dir, paste0(file_prefix, "uncertainty.png")), width = 1400, height = 1100, res = 150)
  plot(cv, col = hcl.colors(100, "Inferno", rev = TRUE),
       main = paste(title_label, "- Uncertainty (Coefficient of Variation)"))
  dev.off()
}

generate_species_previews <- function(species_slug) {
  species_dir <- file.path(DIR_OUTPUTS, species_slug)
  proj_dir <- file.path(species_dir, "Projections")
  # slug is underscore-form (species_to_slug()); the dot-form name used in
  # Projections/ filenames (species_dotname()) is a straight separator
  # swap -- only the slug is available here, not the canonical species
  # string, so this reconstructs it directly rather than calling
  # species_dotname() on a re-derived species name.
  dotname <- gsub("_", ".", species_slug)
  species_label <- gsub("_", " ", species_slug)

  # Suffixes, not a shared infix: current-climate's 5 files only carry
  # "Current" on the continuous one (<dotname>.Current.tif,
  # <dotname>.bin.TSS.tif, ...) -- see required_stage_outputs()'s
  # "R/08_project_current.R" case (R/utils.R), which this exactly mirrors.
  # Future-scenario files are symmetric: the scenario name prefixes all 5
  # (<dotname>.<scenario>.tif, <dotname>.<scenario>.bin.TSS.tif, ...) --
  # mirrors that same function's "R/09_project_future_scenarios.R" case.
  raster_group_exists <- function(paths) all(file.exists(paths))
  load_raster_group <- function(paths) {
    list(cont = rast(paths[1]), tss = rast(paths[2]), roc = rast(paths[3]),
         p10 = rast(paths[4]), cv = rast(paths[5]))
  }

  current_paths <- required_stage_outputs("R/08_project_current.R", species_slug, dotname)
  if (!raster_group_exists(current_paths)) {
    log_msg("11_generate_color_previews: skipping", species_slug, "-- missing current-climate raster outputs")
    return(invisible(NULL))
  }

  preview_dir <- file.path(species_dir, "previews")
  ensure_dir(preview_dir)

  current <- load_raster_group(current_paths)
  render_preview_set(preview_dir, "suitability_", species_label,
                      current$cont, current$tss, current$roc, current$p10, current$cv)

  n_scenarios_rendered <- 0
  for (i in seq_len(nrow(FUTURE_SCENARIOS))) {
    row <- FUTURE_SCENARIOS[i, ]
    scenario_name <- future_scenario_name(row$gcm, row$ssp, row$period)
    scenario_paths <- file.path(proj_dir, paste0(dotname, ".", scenario_name,
      c(".tif", ".bin.TSS.tif", ".bin.ROC.tif", ".bin.P10.tif", ".EMcv.tif")))
    if (!raster_group_exists(scenario_paths)) next  # not yet projected -- 09 is resumable per scenario

    scenario <- load_raster_group(scenario_paths)
    render_preview_set(preview_dir, paste0("scenario_", scenario_name, "_"),
                        paste0(species_label, " (", scenario_name, ")"),
                        scenario$cont, scenario$tss, scenario$roc, scenario$p10, scenario$cv)
    n_scenarios_rendered <- n_scenarios_rendered + 1
  }

  log_msg("11_generate_color_previews:", species_label, "-> 5 PNGs (current) +",
          n_scenarios_rendered * 5, "PNGs (", n_scenarios_rendered, "future scenarios) written to", preview_dir)
}

species_dirs <- list.dirs(DIR_OUTPUTS, full.names = FALSE, recursive = FALSE)
for (slug in species_dirs) {
  generate_species_previews(slug)
}

log_msg("11_generate_color_previews: done.")
