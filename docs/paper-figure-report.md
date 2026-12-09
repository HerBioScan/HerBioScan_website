# Paper figure work: data fixes and specimen selection

Covers two pieces of work for the HerBioScan paper figure:

1. **Part 1**: fixing the morphology data problems found in the audit, so only real pipeline measurements show (branch `paper-figure-data`).
2. **Part 2**: choosing the specimens to run through the leaf measurement pipeline for Panel B (one species, two regions) and Panel C (two species).

Status: nothing is committed or pushed. Part 1 is uncommitted on the local branch `paper-figure-data`. Part 2 changed no repo files; its outputs are two CSVs outside the repo.

---

## Part 1: Real-data-only morphology (`paper-figure-data`)

### Result

The species pages now show real Herbascan measurements, with whole leaves and partial leaves kept apart. The full backend suite passes (637 tests, including 9 new ones in `tests/Feature/MeasurementComponentTypeTest.php`). `tsc` is clean. ESLint reports the same 8 errors with and without the changes, so none are new. The two page changes were checked by running the controllers on a seeded database, not in a browser.

### Problems confirmed and fixed

**1. `component_type` was null on every real measurement (148 rows).**
Herbascan sends no type. Components (`extract_job_components`) arrive later with the pipeline class.
- `PlantMeasurement::fillComponentTypes()` copies the class (`leaf_whole`, `leaf_partial`) onto measurements by joining `plant_measurements.component_name = extract_job_components.leaf_name` within a job. It only fills NULLs, so it is safe to re-run.
- It runs after component ingest (`ComponentIngestService`), after both measurement importers (`ResultProcessingService`) and in `RealDigitisationJobSeeder`.
- Migration `2026_11_30_000000_backfill_plant_measurement_component_type.php` backfills old rows.
- The legacy name `whole_leaf` is read as `leaf_whole`, including in old `ranges=` URLs. An untyped row is read through its component, so aggregation works even before a backfill.
- Size statistics cover whole leaves only (plus the legacy `blade` and `petiole`). Partial leaves are counted and never averaged.

**2. Aggregation** (`PlantMeasurementAggregationService`).
- Returns mean, sample SD, min and max for area, perimeter and aspect ratio, plus `count`. SD is null when n is 1.
- `aspect_ratio` is a string column; it is now cast to a number and non-numeric values are ignored.
- `samplesBySheetIds` returns every leaf of a sheet instead of one per type.
- `?verified=1` keeps only components with status `confirmed` or `edited`. It works on `/species` and `/species/{id}`, with a "Verified only" toggle on both pages, and applies to the range filter and slider bounds. Default behaviour is unchanged.

**3. `PaperFigureSeeder`** seeds taxonomy, institutions, species, trait labels, users, the GBIF herbarium sheets and the 30 real jobs.
- It skips `PlantMeasurementSeeder` and `DemoLeafMeasurementSeeder` (both use `fake()` values) and `ExtractJobSeeder` (hand-written fake jobs that also feed `PlantMeasurementSeeder`).
- `DatabaseSeeder` is untouched.
- Command, from `herbarium_digitisation/` (wipes the DB it points at):
  ```
  php artisan migrate:fresh --seed --seeder=PaperFigureSeeder
  ```
  This is documented in the repo-root `CLAUDE.md`.

**4. An extra bug found while verifying.** `SpeciesController::show` inner-joined `institutions`, but pipeline sheets have no institution row. That dropped 8 of the 9 real *D. borneensis* and *D. alatus* sheets from the detail page. It is now a left join that falls back to the sheet's own `institution_name`, with a test.

### Files changed

| Area | Files |
|---|---|
| Backend | `app/Models/PlantMeasurement.php`, `app/Services/PlantMeasurementAggregationService.php`, `app/Services/ComponentIngestService.php`, `app/Services/ResultProcessingService.php`, `app/Http/Controllers/SpeciesController.php`, `database/seeders/RealDigitisationJobSeeder.php` |
| New | `database/seeders/PaperFigureSeeder.php`, `database/migrations/2026_11_30_000000_backfill_plant_measurement_component_type.php`, `tests/Feature/MeasurementComponentTypeTest.php` |
| Frontend | `resources/js/pages/user/species.tsx`, `resources/js/pages/user/species-detail.tsx`, `resources/js/lib/i18n/locales/{en,ms,zh}.ts` |
| Other | `tests/Feature/SpeciesBrowseTest.php` (one assertion updated), `CLAUDE.md` |

Unrelated modified and staged files already in the working tree (Auth tests, `tests/Pest.php`, `start-dev.ps1`, the playwright skill files and others) were left alone.

### How it was verified

- Full suite: 637 passed, 2440 assertions. Reverting the ingest fix makes the new ingest test fail.
- Tests cover: type set on ingest; backfill fills only NULLs and is idempotent; whole-leaf-only averages and bounds; legacy `whole_leaf` fold; untyped rows excluded; SD/min/max including non-numeric aspect ratio and n=1; verified-only through the service, `/species`, `/species/{id}` and the range filter; all leaves per sheet; a pipeline sheet without an institutions row.
- A throwaway Postgres database was seeded with `PaperFigureSeeder` (the dev DB was never touched) and dropped afterwards. The real controllers were called against it: `/species/5` and `/species/2` now show 4 and 8 sheets with per-leaf rows, and the legacy `whole_leaf` range key still filters correctly.

### Real whole-leaf measurements per species

Area in cm² (the `area` field). Whole-leaf counts are what the stats use.

| Species | Whole (n) | Partial | Area mean ± SD | Min–max |
|---|---|---|---|---|
| *D. borneensis* | **15** | 28 | 20.16 ± 9.26 | 7.73–38.6 |
| *D. alatus* | **9** | 8 | 65.34 ± 40.2 | 8.61–115.94 |
| *D. acutangulus* | 8 | 7 | 25.68 ± 6.15 | 15.03–33.86 |
| *D. geniculatus* | 7 | 4 | 40.32 ± 13.39 | 24.56–65.47 |
| *D. baudii* | 2 | 7 | 56.35 ± 10.67 | 48.81–63.9 |
| *D. caudiferus Merr.* | 2 | 0 | 66.04 ± 9.94 | 59.01–73.07 |
| *D. retusus* | 1 | 7 | 36.91 (SD n/a) | |
| *D. zeylanicus* | 1 | 2 | 181.75 (SD n/a) | |

All 148 rows are accounted for: 63 whole leaves, 83 partial leaves, and 2 untyped (unnamed-leaf rows with no matching component, excluded from every statistic). 18 of the 63 whole leaves sit on sheets with no resolved species, so they appear in no species row. Every real component is already `confirmed`, so verified-only gives the same counts as the default.

### Not fixed, and things to know

- **Sheet images missing locally.** The seeder warns "original missing" for all 30 real-job images. They are not in the repo. Panel B thumbnails and cutouts need `python fetch_models.py --digitisation-samples`.
- **Species name split.** The resolver created "Dipterocarpus caudiferus Merr." as its own species row (id 65), separate from the catalogue's *D. caudifer*. Changing species resolution is a bigger decision, so it was left.
- **Sparse coordinates.** Only about 5 real sheets have latitude, so Panel A still depends on the GBIF mock sheets, which carry no measurements.
- **Browser check.** The layout of the new toggle and the extra stats line was not checked in a browser.
- **Cache.** The slider bounds are cached for 5 minutes, so they can lag briefly after a seed or backfill on a running server.
- **Random users.** `UsersSeeder` also creates 2 random factory users (harmless, not real data).
- **Commit.** Not done. The plan is to propose a commit for approval, with no `Co-Authored-By` trailer and no push.

---

## Part 2: Specimen selection for Panels B and C

### Data caveats

- `herbarium_sheets.json` (6,365 sheets) has **no GBIF occurrence ID and no region/state field**. GBIF IDs were recovered from the GBIF API by matching each image's barcode (all 48 resolved; GBIF state and name agree with the data). Regions were derived from coordinates plus locality text.
- The coordinates are **geocoded from locality text, not collector GPS**. 680 of the 2,560 usable rows carry a country-centroid fallback. 374 sheets share the Sabah centroid and 296 the Sarawak centroid. A Panel A map from these would show state centroids, not collecting sites.
- "Usable" means an image URL and coordinates: 3,803 sheets have no image, 3 have no coordinates, leaving **2,560 usable** (63 species, 50 with at least 10).
- Image quality differs by host. Harvard (`huhspecimenimages`) images are 5792×8688 px, about 40 MB each. Naturalis `format/large` images are about 2 MP and too small for leaf measurement. Selection is therefore Harvard-only.

### Usable sheets: top 15 species

"Hi-res" counts Harvard images. The region column omits rows with a country-level centroid.

| Species | Usable | Hi-res | Trait data | Countries | Regions (derived) |
|---|---|---|---|---|---|
| gracilis | 165 | 43 | Y | ID 67, PH 46, MY 36, TH 13 | Philippines 46, Kalimantan 33, Sumatra 23, Sabah 17, Thailand 13 |
| grandiflorus | 154 | 63 | – | MY 63, PH 56, ID 25, IN 7 | Philippines 56, Sabah 31, Peninsular 15, Kalimantan 12 |
| oblongifolius | 153 | 77 | Y | MY 103, ID 36, BN 6, TH 5 | Kalimantan 36, Peninsular 30, Sarawak 28, Sabah 24 |
| crinitus | 142 | 69 | Y | MY 90, ID 45, BN 7 | Kalimantan 29, Sarawak 29, Peninsular 28, Sumatra 16 |
| kunstleri | 112 | 50 | Y | MY 64, ID 37, PH 5 | Sabah 38, Kalimantan 21, Sumatra 15 |
| hasseltii | 95 | 28 | Y | ID 52, PH 34, MY 5 | Philippines 34, Kalimantan 27, Sumatra 10 |
| caudifer | 95 | 51 | Y | MY 78, ID 13, BN 4 | Sabah 55, Sarawak 16, Kalimantan 13 |
| acutangulus | 91 | 41 | Y | MY 78, BN 7, ID 6 | Sabah 40, Sarawak 29 |
| verrucosus | 89 | 49 | Y | MY 68, BN 13, ID 8 | Sarawak 27, Peninsular 19, Brunei 13, Sabah 12 |
| retusus | 75 | 7 | – | ID 64, MY 3 | Kalimantan 25, Java 22, Sumatra 12 |
| confertus | 72 | 31 | Y | MY 53, ID 19 | Sabah 34, Kalimantan 17, Sarawak 14 |
| lowii | 62 | 23 | Y | MY 35, ID 23, BN 4 | Sabah 12, Sumatra 12, Kalimantan 11, Peninsular 9, Sarawak 8 |
| validus | 61 | 21 | Y | PH 25, MY 22, ID 14 | Philippines 25, Sabah 16, Kalimantan 14 |
| costatus | 60 | 23 | – | MY 23, VN 14, TH 8 | Viet Nam 14, Thailand 8, Peninsular 6 |
| geniculatus | 56 | 34 | Y | MY 48, BN 6 | Sarawak 39, Brunei 6, Sabah 5 |

### Panel B: *D. oblongifolius*, Peninsular Malaysia vs Sarawak

*D. borneensis* and *D. alatus* do not qualify:
- *D. borneensis* is a Borneo endemic. All 43 usable sheets are Borneo (mostly Sarawak), plus some Malaysia-centroid rows.
- *D. alatus* has 22 usable sheets, all mainland or South Asia, with Thailand the largest at 9.

*D. oblongifolius* has 14 hi-res sheets from Peninsular Malaysia and 17 from Sarawak (36 across Borneo). The two regions are separated by the South China Sea. Runner-ups, with Borneo vs Peninsular hi-res counts: *crinitus* (32 vs 11, tight) and *verrucosus* (28 vs 10, also tight).

### Panel C: *D. crinitus* vs *D. lowii*

Both have trait entries and both have hi-res Borneo sheets. Of the pairs checked, this has the highest overall trait overlap (Jaccard 0.33) while still differing in leaf blade and petiole.

| Character | *crinitus* | *lowii* |
|---|---|---|
| Leaf texture | chartaceous | thickly coriaceous |
| Leaf surface | folded between veins | corrugated |
| Leaf blade | elliptic | lanceolate, ovate |
| Leaf base | obtuse | cordate, obtuse (partial overlap) |
| Petiole | slender | stout |

Shared: emergent habit, apex acuminate or obtuse, revolute margin, lateral veins prominent below.

- Taxonomic closeness cannot be established from the repo; "close" here means similar trait vectors only. Check against a monograph before calling them a close pair.
- Blade shape is the character the pipeline can capture, through aspect ratio. Petiole is not a pipeline class.
- If a strong shape contrast matters more than closeness, use *oblongifolius* (elliptic, lanceolate) vs *confertus* (obovate, suborbicular). Blade, base and petiole all differ, but the trait overlap is only 0.06.

### Sheets to process

Full URLs, locality, collector, image size and shared-coordinate counts are in the CSVs:
- `C:\Users\Damian\AppData\Local\Temp\panel_B_sheets.csv` (26 rows; `/tmp/panel_B_sheets.csv` in Git Bash)
- `C:\Users\Damian\AppData\Local\Temp\panel_C_sheets.csv` (22 rows)

These live in the OS temp folder, so copy them somewhere durable if you need them.

Image URL pattern: `https://s3.amazonaws.com/huhspecimenimages/JPG/<barcode>.jpg`. R marks a reserve. DB id is the row in the dev DB's 500-sheet seed; "not seeded" means the sheet exists only in the JSON. The seeder's selection was reproduced and checked against the dev DB (34 of 34 ids matched in an earlier draft of the list).

**Panel B, Peninsular Malaysia (10 + 3 reserves)**

| JSON id | DB id | GBIF ID | Barcode | Locality | Year |
|---|---|---|---|---|---|
| 2354 | 217 | 4014180383 | 02566326 | Lipis, Taman Negara, Pahang | 1996 |
| 2304 | not seeded | 4014191327 | 02566348 | Merapoh, Kuala Lipis, Pahang | 1980 |
| 2365 | not seeded | 4006252304 | 02566307 | S of Kuala Lipis, Pahang | 1924 |
| 2379 | 233 | 4006244311 | 02566322 | Ulu Sungai Sat, Pahang | 1970 |
| 2410 | not seeded | 3993970339 | 02566294 | Sungai Telom, Pahang | 1930 |
| 2348 | not seeded | 4014181306 | 02566328 | Gua Seri, Kelantan | 1962 |
| 2382 | 235 | 4006243313 | 02566302 | Sungei Kelantan, Kuala Krai | 1982 |
| 2359 | not seeded | 4014179335 | 02566350 | Kepong, Selangor | 1961 |
| 2369 | 225 | 4006249301 | 02566300 | FRI Arboretum, Kepong | 1961 |
| 2378 | not seeded | 4006244324 | 02566305 | Kepong, Selangor | 1961 |
| 2383 (R) | 236 | 4006243302 | 02566298 | FRI Arboretum, Kepong | 1962 |
| 2376 (R) | 231 | 4006246323 | 02566299 | FRI Arboretum, Kepong | 1961 |
| 2386 (R) | 239 | 4006242327 | 02566297 | FRI Arboretum, Kepong | 1961 |

**Panel B, Sarawak (10 + 3 reserves)**

| JSON id | DB id | GBIF ID | Barcode | Locality | Year |
|---|---|---|---|---|---|
| 2288 | 173 | 4014193405 | 02566357 | Ulu Balleh, Kapit | 1969 |
| 2324 | 197 | 4014186371 | 02566327 | Ulu Balleh, Kapit | 1979 |
| 2347 | 214 | 4014181314 | 02566329 | Menyiong, Ulu Balleh | 1979 |
| 2355 | 218 | 4014180323 | 02566353 | Ulu Balleh, Kapit | 1970 |
| 2361 | 220 | 4014178379 | 02566352 | Ulu Balleh, Kapit | 1970 |
| 2313 | 189 | 4014188380 | 02566339 | Ulu Sg. Belaga | 1981 |
| 2317 | 192 | 4014187373 | 02566343 | Baleh, Kapit | 1989 |
| 2334 | 203 | 4014183441 | 02566338 | Simanggang, 2nd Div. | 1982 |
| 2337 | 206 | 4014183340 | 02566333 | Sungei Tutoh, Baram | 1966 |
| 2358 | not seeded | 4014179336 | 02566330 | Baram river | 1977 |
| 2374 (R) | 229 | 4006247329 | 02566282 | Ulu Sg. Mengiong, Kapit | 1988 |
| 2390 (R) | not seeded | 4006241311 | 02566310 | Nango Pelagos | 1938 |
| 2392 (R) | 242 | 4006240332 | 02566316 | Sarawak 4th Div. | 1963 |

**Panel C, *D. crinitus* (10 + 2 reserves)**

| JSON id | DB id | GBIF ID | Barcode | Locality | Year |
|---|---|---|---|---|---|
| 2741 | not seeded | 3968441319 | 02565998 | British North Borneo, Sabah | 1915 |
| 2742 | not seeded | 3968441305 | 02566003 | Sipitang, Sabah | 1955 |
| 2686 | 449 | 3968455329 | 02566001 | Gunong Gaharu, Serian | 1960 |
| 2640 | 410 | 3971123311 | 02566010 | Labir N.P., Miri | 1983 |
| 2695 | 456 | 3968452310 | 02566016 | Bukit Lambir, Miri | 1966 |
| 2689 | 452 | 3968453347 | 02565951 | Bkt. Raya, Kapit | 1965 |
| 2690 | 453 | 3968453319 | 02565978 | Bkt. Raya, Kapit | 1965 |
| 2703 | 461 | 3968450303 | 02565961 | Bkt. Raya, Kapit | 1965 |
| 2710 | 468 | 3968448342 | 02566014 | Bukit Raya, Kapit | 1966 |
| 2708 | 466 | 3968449309 | 02565990 | Lambir Hills, Miri | 1961 |
| 2719 (R) | 474 | 3968446327 | 02565993 | Sabal F.R., Serian | 1962 |
| 2725 (R) | 480 | 3968445329 | 02565981 | Lambir Hills, Miri | 1961 |

**Panel C, *D. lowii* (10, no reserves)**

| JSON id | DB id | GBIF ID | Barcode | Locality | Year |
|---|---|---|---|---|---|
| 2415 | not seeded | 3993969370 | 02566244 | British North Borneo, Sabah | 1915 |
| 2434 | 273 | 3993967339 | 02566235 | Mt. Silam, Tawau | 1990 |
| 2437 | 275 | 3993967322 | 02566254 | Garson Road, Tawau | 1963 |
| 2462 | not seeded | 3993963350 | 02566255 | Usak, Weston | 1955 |
| 2513 | 321 | 3993956332 | 02566237 | Silam Block 8, Tawau | 1963 |
| 2425 | 266 | 3993969306 | 02566246 | Semengoh Arboretum, Kuching | 1961 |
| 2454 | not seeded | 3993964333 | 02566256 | Semengoh F.R., Kuching | 2022 |
| 2464 | 293 | 3993963341 | 02566250 | Semengoh Arboretum, Kuching | 1961 |
| 2495 | 313 | 3993958327 | 02566253 | Semengoh Arboretum, Kuching | 1972 |
| 2517 | 323 | 3993956312 | 02566236 | 6th Mile F.R., Kuching | 1962 |

*D. lowii* has only 10 clean hi-res Sabah/Sarawak sheets, so it has no reserves.

**Overlap with existing jobs.** None of the 48 sheets is in `jobs.json`. Only 8 of the 30 real jobs match any GBIF sheet (by SHA-1 of the image URL), and none is one of these species.

**Ruler visibility.** All 48 image URLs answered a range request. Two sheets were viewed (2354 and 2425), and both show a 10 cm ruler and a colour chart. The other 46 were not checked.

**Caveats on the lists**
- **Panel C geography is unbalanced.** *crinitus* has only 2 clean Sabah sheets, so it is 2 Sabah + 8 Sarawak, against *lowii* at 5 + 5.
- **Pseudo-replication.** The label on 2425 says it is the same tree as sheet 2464 (collector Rosli). 4 of the 5 Sarawak *lowii* sheets are from the Semengoh Arboretum. The Kepong reserves (2383, 2376, 2386) are also arboretum material.
- **Large leaves.** *lowii* leaves are very large and one touches the sheet edge in 2425, so expect more `leaf_partial` and fewer whole-leaf measurements.
- **Placeholder dates.** Several collection dates are Jan-01 placeholders for year-only records.
- **Locality filter.** Sheets whose locality text contradicts the region were excluded, for example 2285 (Kelantan and Sabah) and one "Seremban, Sarawak".

### Submitting to Herbascan through the app

1. The app takes uploaded files only; there is no import from URL. Download the 48 JPGs first, about 1.9 GB. The largest is 46 MB, under the 50 MB per-file cap, and PHP's `upload_max_filesize` is 500M.
2. Upload on `/digitisation`. The client splits a batch into requests of at most 10 files and 30 MB, so each 40 MB file goes in its own request. All requests append to one job, and the last one starts IQC. IQC needs the `iqc` queue worker running.
3. After IQC, "submit" sends the accepted images to Herbascan (and OCR) through `HerbascanService::submitStoredImages`. That is one multipart POST to `/api/v1/jobs/upload` carrying all images, so batch submission works. No cap on total files per job was found.
4. **Use one job per species-region group at minimum.** The gallery pages attribute every measurement in a job to the first image's sheet. For paper numbers, take the per-job `measurements.csv` and map each component back to its image by the filename prefix. Name the files by GBIF ID or barcode so that mapping is trivial.
5. **Do not trust the species the app assigns.** It comes from OCR of the label (`jobs.json` has misreads such as "Dipterocarpus hallucifolius"), so use the CSVs for species and region.

### Provenance

**Sheet data**
- `herbarium_sheets.json` came in with commit `d6d2835` (Phyllis Yong, 2026-08-25, "update mock data").
- The GBIF download keys are in `sdm_pipeline/config.R` and its README:
  - `0021433-260806074905277`: 6,639 preserved specimens with images, created 2026-08-18, DOI `10.15468/dl.crk276`.
  - `0020069-260806074905277`: 414 human-observation and material-sample records, DOI `10.15468/dl.xrz593`.
  - Both are CC BY-NC 4.0.
- The link to the mock data is an inference, though a strong one: `field_photos.json` has exactly 414 records, and the sheets file has 6,365 records (at most 6,639). The `create_mock_data/` folder is not in the repo.
- Cite the DOI, plus Harvard University Herbaria / Arnold Arboretum (institution code A) for the sheets used.

**Name backbone**
The World Flora Online Plant List (June 2026) was used for name cross-checking (commit `493609c`).

**Trait data (`database/data/ground_truth.json`)**
Source: the Sarawak gazetteer, per NatalieRobert (relayed by the user on 2026-11-29). The exact reference is still to be added. The repo itself records no source:
- It entered in a single commit, `f24dde1` (NatalieRobert, 2026-10-13, "feat : apply attribute filter on gallery page — seed the species level attribute"). Later commits are only a revert and a re-merge.
- No commit message, README, importer docblock, doc or script names a source or a generating process.
- The file has no metadata: just 55 attributes and multi-hot vectors for 38 species.
- Two species names are misspelled ("eurynchus", "grandifloras"), and some species have empty categories. A blank therefore means "not recorded", not "absent".
- The name and encoding suggest an ML labelling set, but nothing in `ai_service_identification` uses it.

Cite the Sarawak gazetteer once the exact reference is known.
