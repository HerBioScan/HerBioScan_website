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

# ---- Shared web-export helper (used by 09_export_web_assets.R) ----

WEB_RASTER_LAYERS <- list(
  continuous = "suitability_continuous.tif",
  binary_tss = "suitability_binary_tss.tif",
  binary_roc = "suitability_binary_roc.tif",
  uncertainty = "suitability_uncertainty.tif"
)
