# =====================================================
# 01: Extract real (non-fallback) GBIF occurrence coordinates
#     for every species present across OCCURRENCE_FILES.
#
#     create_mock_data/'s own convert_dwc.py pipelines (herbarium_sheet/,
#     field_photo/) fill missing coordinates with a fallback for the
#     app's own map display -- those fallback coordinates are NOT used
#     here, since using them would fake spatial precision and corrupt
#     the model. This script reads the raw GBIF occurrence.txt files
#     directly and keeps only rows with a real, non-empty
#     decimalLatitude/decimalLongitude, bypassing the fallback entirely.
#
#     OCCURRENCE_FILES (config.R) is now two separate GBIF downloads --
#     one PRESERVED_SPECIMEN, one HUMAN_OBSERVATION -- read and combined
#     here so the model still trains on every real coordinate GBIF has,
#     not just one basis-of-record subset.
#
#     The species list is derived from the data itself (every
#     distinct, non-blank `species` value) rather than hardcoded,
#     and written to SPECIES_LIST_FILE for downstream stages to
#     read. Species without enough data end up skipped later, once
#     QC and thinning are known -- see 03b_thin_coordinates.R.
# =====================================================

library(readr)
library(dplyr)

ensure_dir(DIR_OCC_EXTRACTED)

occ_raw <- bind_rows(lapply(OCCURRENCE_FILES, read_tsv,
                             quote = "", col_types = cols(.default = "c"),
                             progress = FALSE))

target_species <- sort(unique(occ_raw$species))
target_species <- target_species[!is.na(target_species) & trimws(target_species) != ""]

write.csv(data.frame(species = target_species), SPECIES_LIST_FILE, row.names = FALSE)
log_msg("01_extract_occurrences:", length(target_species),
        "distinct species found across", length(OCCURRENCE_FILES), "OCCURRENCE_FILES")

extraction_log <- data.frame(species = character(), n_extracted = integer(),
                              stringsAsFactors = FALSE)

for (sp in target_species) {
  sp_rows <- occ_raw %>%
    filter(species == sp) %>%
    filter(!is.na(decimalLatitude), !is.na(decimalLongitude),
           decimalLatitude != "", decimalLongitude != "") %>%
    mutate(decimalLatitude = as.numeric(decimalLatitude),
           decimalLongitude = as.numeric(decimalLongitude)) %>%
    filter(!is.na(decimalLatitude), !is.na(decimalLongitude))

  write_species_csv(sp_rows, DIR_OCC_EXTRACTED, sp)
  extraction_log <- rbind(extraction_log,
                           data.frame(species = sp, n_extracted = nrow(sp_rows)))
  log_msg("01_extract_occurrences:", sp, "->", nrow(sp_rows), "real-coordinate records")
}

write.csv(extraction_log, file.path(DIR_OCC_EXTRACTED, "extraction_log.csv"), row.names = FALSE)
log_msg("01_extract_occurrences: done.")
