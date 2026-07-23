# =====================================================
# 01: Extract real (non-fallback) GBIF occurrence coordinates
#     for the target species from occurrence.txt.
#
#     create_mock_data/convert_preserved_dwc.py fills missing
#     coordinates with a 4-tier fallback for the app's own map
#     display -- those fallback coordinates are NOT used here,
#     since using them would fake spatial precision and corrupt
#     the model. This script reads occurrence.txt directly and
#     keeps only rows with a real, non-empty decimalLatitude/
#     decimalLongitude, bypassing the fallback entirely.
# =====================================================

library(readr)
library(dplyr)

ensure_dir(DIR_OCC_EXTRACTED)

target_species <- c(POC_SPECIES, FALLBACK_SPECIES)

occ_raw <- read_tsv(OCCURRENCE_FILE, quote = "", col_types = cols(.default = "c"),
                     progress = FALSE)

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
