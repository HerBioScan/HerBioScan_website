# Country and state/province centroids

`countryref_centroids.json` is the list `App\Support\SheetLocation::isApproximate()` checks a sheet's
coordinates against (the `coordinates_approximate` flag; the map hides such pins by default).

- **Source:** the `countryref` table of the R package CoordinateCleaner (Zizka et al. 2019, *Methods in
  Ecology and Evolution* 10: 744-751), the table its `cc_cen()` test uses to flag records sitting on a
  country or province centroid. Its `province` rows are the Natural Earth admin-1 (states and
  provinces) label points; the `country` rows are Natural Earth / GeoLocate country centroids.
  Pinned to commit `98273e96` of `ropensci/CoordinateCleaner` (package version 3.0.1).
- **Rule:** a coordinate is approximate when 8 or more sheets share the pair AND it lies within 0.5
  degrees (latitude and longitude each) of any point in the list, country or state/province
  (`SheetLocation::centroidKeys`). `cc_cen`'s own buffer is 1 km, but see Limit.
- **Rebuild:** `pip install pyreadr && python docs/paper-figure/build_centroids.py`.
- **Limit:** the GBIF mock sheets were geocoded from locality text by a different gazetteer, whose
  country and state fallbacks lie 10 to 64 km from these centroids, so a 0.01 degree test matches only 26
  of 6,362 sheets with coordinates. Half a degree is wide enough to reach them, and the shared-by-8 test
  keeps a genuine site near a centroid from being flagged. Sheets flagged, of 6,362 with coordinates:
  near a centroid only, 26 (0.01 degrees), 678 (0.1), 4,083 (0.5); shared by 8 or more only, 4,390;
  shared AND near, 412 (0.1) or 2,994 (0.5, the rule; 44 coordinate pairs).
