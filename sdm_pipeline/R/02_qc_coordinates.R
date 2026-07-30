# =====================================================
# 02: Coordinate QC -- bounding-box filter + CoordinateCleaner.
#     All exclusions are logged with a reason (never silently
#     dropped) to data/occurrence_qc/qc_flags.csv.
# =====================================================

library(CoordinateCleaner)
library(dplyr)

ensure_dir(DIR_OCC_QC)

target_species <- c(POC_SPECIES, FALLBACK_SPECIES)

qc_flags <- data.frame(row_key = character(), species = character(),
                        gbifID = character(), decimalLatitude = numeric(),
                        decimalLongitude = numeric(), reason = character(),
                        stringsAsFactors = FALSE)

final_counts <- c()

for (sp in target_species) {
  df <- read_species_csv(DIR_OCC_EXTRACTED, sp)
  if (is.null(df) || nrow(df) == 0) {
    final_counts[sp] <- 0
    next
  }
  df$row_key <- paste0(species_to_slug(sp), "_", seq_len(nrow(df)))

  # ---- bounding-box filter ----
  in_bbox <- df$decimalLongitude >= STUDY_EXTENT["xmin"] &
             df$decimalLongitude <= STUDY_EXTENT["xmax"] &
             df$decimalLatitude  >= STUDY_EXTENT["ymin"] &
             df$decimalLatitude  <= STUDY_EXTENT["ymax"]

  bbox_dropped <- df[!in_bbox, ]
  if (nrow(bbox_dropped) > 0) {
    qc_flags <- rbind(qc_flags, data.frame(
      row_key = bbox_dropped$row_key, species = sp,
      gbifID = bbox_dropped$gbifID,
      decimalLatitude = bbox_dropped$decimalLatitude,
      decimalLongitude = bbox_dropped$decimalLongitude,
      reason = "outside_study_extent_bbox"
    ))
  }
  df <- df[in_bbox, ]

  # ---- CoordinateCleaner ----
  if (nrow(df) > 0) {
    cc_flags <- clean_coordinates(
      x = df, lon = "decimalLongitude", lat = "decimalLatitude",
      species = "species",
      tests = c("capitals", "centroids", "equal", "gbif",
                "institutions", "zeros", "duplicates")
    )

    fail_cols <- grep("^\\.", names(cc_flags), value = TRUE)
    failed <- !cc_flags$.summary

    if (any(failed)) {
      failed_df <- df[failed, ]
      failed_flags <- cc_flags[failed, fail_cols, drop = FALSE]
      reasons <- apply(failed_flags, 1, function(row) {
        bad <- names(row)[!row]
        paste0("coordinate_cleaner_", bad[1])
      })
      qc_flags <- rbind(qc_flags, data.frame(
        row_key = failed_df$row_key, species = sp,
        gbifID = failed_df$gbifID,
        decimalLatitude = failed_df$decimalLatitude,
        decimalLongitude = failed_df$decimalLongitude,
        reason = reasons
      ))
    }
    df <- df[cc_flags$.summary, ]
  }

  write_species_csv(df, DIR_OCC_QC, sp)
  final_counts[sp] <- nrow(df)
  log_msg("02_qc_coordinates:", sp, "->", nrow(df), "records after QC")
}

write.csv(qc_flags, file.path(DIR_OCC_QC, "qc_flags.csv"), row.names = FALSE)

# ---- hard-fail check ----
below_min <- final_counts[POC_SPECIES][final_counts[POC_SPECIES] < MIN_POINTS_PER_SPECIES]
if (length(below_min) > 0) {
  log_msg("02_qc_coordinates: WARNING -- below MIN_POINTS_PER_SPECIES:",
          paste(names(below_min), collapse = ", "),
          "-- falling back to", FALLBACK_SPECIES)
  if (final_counts[FALLBACK_SPECIES] < MIN_POINTS_PER_SPECIES) {
    stop("02_qc_coordinates: fallback species also below MIN_POINTS_PER_SPECIES. Aborting.")
  }
}

log_msg("02_qc_coordinates: done.")
