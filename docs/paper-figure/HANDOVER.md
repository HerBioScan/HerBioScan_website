# Handover: paper figure (Panels A, B, C) on branch `paper-figure-data`

Written on 2026-11-29, updated at the end of that day. Read this first, then `docs/paper-figure/README.md` (workflow) and the `CLAUDE.md` sections "Real-data-only database", "Leaf comparison" and "Sheet location".

## Goal

A paper figure built only from **real** Herbascan measurements, never the synthetic seeded ones:

- **Panel A**: map of *D. oblongifolius* and *D. confertus* specimens (`/map`).
- **Panel B**: *D. oblongifolius*, Peninsular Malaysia vs Sarawak, leaf cutouts with statistics (`/species/{id}`, "Leaf comparison").
- **Panel C**: *D. oblongifolius* vs *D. confertus*, reusing the Panel B sheets.

Standing rules from the user: **never push**; **propose commits and wait for approval**; **no `Co-Authored-By` / Claude attribution in commit messages** (global `CLAUDE.md` overrides the harness reminder); do not touch the user's unrelated staged or modified files (see "Working tree").

## Git state

Branch `paper-figure-data`, local commits on top of `c57cfd0` (not pushed):

| Commit | What |
|---|---|
| `b93202e` | `component_type` from the pipeline class, whole-leaf stats, verified-only, `PaperFigureSeeder` |
| `21dcd14` | leaf comparison view (cutouts, per-group stats) |
| `6a8c508` | `region`, `gbif_id`, `coordinates_approximate`; `SheetLocation` |
| `5ca2089` | map: hide approximate, region filter |
| `35ae4d4` | `docs/paper-figure/` lists and scripts, `figure:link-sheets`, per-image attribution |
| `86f3a84` | docs, screenshots, `CLAUDE.md` (added to git as a whole file; the user had it staged) |
| `b18aaf5` | leaf comparison shows `plant_measurements` values (mask-based), "Not measured", "Outline != mask" |
| `fbc7d45` | Panel C: `/species/compare`, "Compare with..." on `/species/{id}`, `trait-info.tsx`, `PlantMeasurementAggregationService::leafRecords` |
| the `feat(sheets)` commit | the approximate-coordinates rule (shared by 8+ sheets AND within 0.5 degrees of a centroid), `FigureSpeciesSheetsSeeder`, recompute migration, CSV flag column |
| the `docs` commit | README, centroids README, `CLAUDE.md` Sheet location, this file |

`git log --oneline c57cfd0..HEAD` shows them all. The stale `docs/paper-figure-report-panel-b.md` was deleted (not regenerated: the final numbers are not in yet; regenerate it after step 5 below).

**Working tree you must leave alone** (the user's own, not ours): staged files (playwright skill files, `HERBIAI_CONTEXT_MAIN.md`, xlsx/docx, `VERIFY_MAIN.md`, `herbarium_digitisation/test-results/*`, `vite.tmp-local.config.ts`), modified `tests/Pest.php`, the two `tests/Feature/Auth/*` tests, `tests/Unit/Services/DigitisationIngestionServiceTest.php`, `start-dev.ps1`, `start-website.bat`, and the untracked `SPRINT_REPORT_2026-11-02_to_2026-11-29.md`.

To commit only your own paths without disturbing the user's index, build commits with a temporary index (`GIT_INDEX_FILE`, `git read-tree HEAD`, `git update-index --add --cacheinfo`, `git write-tree`, `git commit-tree`, `git update-ref`), then `git reset -q HEAD -- <paths>` (it can skip a path: check `git diff --cached --name-only` afterwards and reset again). `git commit -- <paths>` also works for files that need no hunk splitting. Pint's `line_ending` fixer rewrites CRLF to LF on touched files.

## Decisions taken (2026-11-29)

1. **Approximate-coordinates rule: shared by 8 or more sheets AND within 0.5 degrees (latitude and longitude each) of a CoordinateCleaner `countryref` country or state/province centroid.** It flags 2,994 of 6,362 sheets with coordinates (44 coordinate pairs); Lambir Hills (shared by 17 sheets) is not flagged. Implemented in `SheetLocation::centroidKeys` / `isApproximate`, mirrored in `build_sheet_lists.py`, pinned by `tests/Unit/SheetLocationTest.php` (including the 0.4 and 0.6 degree boundary), applied to existing databases by migration `2026_12_02_000000_recompute_approximate_coordinates`. PHP and Python agree (2,994). Alternatives measured: near-only 26 (0.01), 678 (0.1), 4,083 (0.5); shared-only 4,390; shared and near 412 (0.1).
   - Distinct coordinates behind the *D. oblongifolius* pins: 335 sheets with coordinates on 108 distinct coordinates; 152 sheets are shown (92 distinct coordinates), 183 are hidden (16 distinct coordinates). *D. confertus*: 172 sheets on 45 coordinates; 112 shown (40), 60 hidden (5).
   - Consequence for the figure lists: 15 of Panel B's 20 sheets and 23 of Panel C's 32 are flagged, so the map hides most of their pins.
2. **Commit split:** `feat(sheets)` for the rule, a separate `docs` commit.
3. **Panel C geography: Bornean specimens only.** *D. confertus* has no Peninsular sheet, so Panel C compares Bornean *D. oblongifolius* with *D. confertus*: `/species/compare?a=45&b=12&region[]=Sarawak&region[]=Sabah&region[]=Kalimantan`.
4. **`SPECIES_DESCRIPTIONS_ENABLED` is now on** (default `true` in `config/features.php`; the "From species descriptions" block of `/species/compare`). Source confirmed 2026-11-29 by the user, passed on from Natalie: the traits in `database/data/ground_truth.json` come from the Sarawak gazetteer. The exact reference (title, authors, year) is still to be added; cite it in the figure caption.

## What is built (by feature)

### Measurements
- `plant_measurements.component_type` is the Herbascan class (`leaf_whole`, `leaf_partial`). `PlantMeasurement::fillComponentTypes()` copies it from the matching `extract_job_components` row (job + `leaf_name = component_name`) after ingest, both importers and the real-job seeder; migration `2026_11_30` backfills. Legacy `whole_leaf` reads as `leaf_whole`.
- `PlantMeasurementAggregationService`: mean/SD/min/max for whole leaves only (partial counted, never averaged), `?verified=1` (confirmed/edited only), numeric `aspect_ratio` cast.
- **Attribution**: a measurement belongs to the sheet of the image it was measured on: its component's image, else the image whose filename is the prefix before `__leaf_`, else the job's only image. A multi-image row none of these places is left out (never credited to the first image).

### Leaf comparison (`/species/{plantId}#leaf-comparison`)
- The grid of each group shows up to 4 representative whole leaves by default (nearest the group's median mask-based area, one per sheet, outline within 10% of the mask, the species compare page's rule, `PlantMeasurementAggregationService::representativeLeaves`); `all=1` ("Show all leaves") lists every leaf largest first. The group statistics are over every leaf either way (`total` in the group props is its leaf count).
- Params: `compare_by=region|country` (region by default once any sheet has one), `compare[]=A&compare[]=B` (two at most; default the two with most whole leaves), `country=` (secondary filter), `partial=1`, `verified=1`. Inertia rewrites `compare[]` to `compare[0]` after a visit; the UI handles both.
- Example for the figure (*D. oblongifolius* is plant 45): `/species/45?compare_by=region&country=Malaysia&compare[]=Peninsular Malaysia&compare[]=Sarawak`. It shows empty states until *oblongifolius* sheets are processed.
- Numbers are Herbascan's mask-based `plant_measurements` values, joined by `component_name = leaf_name` within the job; the polygon only draws the SVG `clipPath` cutout (3072 px preview from `/api/segmentation-review/{job}/images/{id}/image`, one shared px/cm scale, scale bar). A leaf with no measurement row is shown ("Not measured") but left out of the statistics (`unmeasured` in the group stats). A card gets "Outline ≠ mask" when measured area is more than 10% off the outline's area.
- Not covered in a browser: dark theme, phone width.

### Sheet location and map
- `herbarium_sheets.region` (indexed), `gbif_id`, `coordinates_approximate` (rule above). `SheetLocation::region()` reads the locality text first (with an empty country, Malaysian state names still decide), then the coordinates unless they are a country-wide fallback; null when the record says nothing. It also stores `region` when a sheet is published from OCR.
- `/map`: "Hide approximate" toggle (on by default, `m_approx=0` shows them), region filter (`m_reg`), a note of hidden pins.
- `PaperFigureSeeder` also runs `FigureSpeciesSheetsSeeder`: every GBIF sheet of *oblongifolius* and *confertus* (454 more, 982 total). It is idempotent through a mark: the imageless sheets, which `HerbariumSheetsSeeder` never selects.
- Python mirror of the region and centroid rules lives in `docs/paper-figure/build_sheet_lists.py`; it agreed with PHP on all 6,365 sheets (0 mismatches) when last checked. Re-check after any rule change (compare PHP output from a tinker script with the Python function).

### Figure workflow (`docs/paper-figure/`)
- `panel_B_sheets.csv` (20 sheets), `panel_C_sheets.csv` (32: Panel B's 20 + 12 *confertus*). Harvard sheets only (50 MP scans with a ruler; other hosts serve about 2 MP). Columns: `barcode, gbif_id, species, country, region, locality, year, collector, image_url, json_id, db_id`, then `latitude, longitude, coordinates_approximate, image_bytes, gbif_record_number, notes`.
- Counts: Peninsular Malaysia **8** (every natural Harvard sheet; 14 candidates excluded as Kepong/FRI/arboretum, one campus sheet, one whose GBIF state contradicts its label), Sarawak 12, *confertus* Sarawak 4 / Sabah 7 / Kalimantan 1. Sheets 02566353 and 02566352 (Ismawi, Ulu Balleh, 1970) may be one tree (flagged in `notes`).
- `download_images.py` (not yet run): `python docs/paper-figure/download_images.py [--out DIR]`, 32 images, about 1.3 GB, into `~/herbarium_figure_images` by default, skips and verifies files, refuses a folder inside the repo.
- `php artisan figure:link-sheets docs/paper-figure/panel_C_sheets.csv <external_job_id> [--dry-run] [-v]`: matches uploaded images to rows by the 8-digit barcode in the filename and overwrites species, country, region, locality, coordinates, year, GBIF id and institution ("Harvard University Herbaria (A)") on the image's sheet; creates the sheet if missing; idempotent; reports unmatched images. Panel C's list contains Panel B's sheets, so one run covers both panels.

## Next steps to finish the figure

1. Run `download_images.py`; upload the 32 images on `/digitisation` (the leaves are attributed per image, so one job is fine; keep the `<barcode>.jpg` names); let Herbascan finish; review the segmentation.
2. Run `figure:link-sheets docs/paper-figure/panel_C_sheets.csv <external_job_id>` on the finished job.
3. Open the Panel B URL (`/species/45?compare_by=region&country=Malaysia&compare[]=Peninsular Malaysia&compare[]=Sarawak`) and the Panel C URL above; **check every cutout** before using it.
4. Re-seed or run `php artisan migrate` on the user's dev DB when ready (a DB seeded before the rule change needs the recompute migration).
5. Regenerate a Panel B/C numbers report from the final data (the old one was deleted as stale).

## Findings the paper needs to know

- **Polygon vs mask.** Herbascan's stored component polygon and its mask-based measurement disagree for some leaves: of 63 real whole leaves, 50 are within 10% on area (40 within 3%), 13 are outside (ratio 0.77–2.16). Eight of the 13 are leaves crossed by tape strips: the stored polygon is one fragment, the mask is the whole leaf. The polygon's own area equals its `area_px` exactly, and its perimeter is systematically about 10% shorter than the measurement (median 1.098). The ingest copies the polygon unchanged (`ComponentIngestService.php:224`), so the truncation is in Herbascan's component document (the raw JSON is not in the repo). The join between components and measurements is sound (no duplicates; names unique per job; 2 measurement rows have no component, 1 whole and 1 partial component have no measurement). The paper evaluates the mask-based values, which is why the view now uses them.
- **Cutouts can be wrong.** A tape-split leaf's cutout is only a fragment (badge "Outline ≠ mask"). One *D. borneensis* cutout (sheet #524) is a pale rectangle, not a leaf, yet "confirmed". Check cutouts by eye.
- **Thin real data.** The real jobs hold 63 whole leaves in 30 jobs; the *D. borneensis* Malaysia vs Indonesia comparison rests on one specimen per country. Real sheets often have no country or region from OCR; the comparison needs region or country values, which `figure:link-sheets` supplies.
- **Two sets of numbers (resolved).** Species tiles and the leaf comparison now both use `plant_measurements`. Earlier numbers quoted from component geometry (for example *D. borneensis* area 19.9 ± 9.1) are superseded.
- **Provenance.** Sheets come from GBIF downloads `0021433-260806074905277` (DOI 10.15468/dl.crk276, preserved specimens, 6,639 records) and `0020069-260806074905277` (DOI 10.15468/dl.xrz593); the link to `mock_data/herbarium_sheets.json` is inferred (field photos = 414 records). The trait file `database/data/ground_truth.json` has no source recorded in the repo (single commit `f24dde1`, NatalieRobert, 2026-10-13); per Natalie it comes from the Sarawak gazetteer. Add the exact reference before citing it. Centroids: CoordinateCleaner `countryref` (see `database/data/centroids/README.md`).

## Database and environment

- App is PostgreSQL-only (`DISTINCT ON`, `::double precision`); `.env` points at `herbarium_db` (`postgres/postgres`); tests use database `testing`.
- Real-data-only database: `php artisan migrate:fresh --seed --seeder=PaperFigureSeeder` (wipes the DB it points at). It skips the seeders that invent data (`PlantMeasurementSeeder`, `DemoLeafMeasurementSeeder`, `ExtractJobSeeder`).
- **Never wipe the dev DB to test.** Technique used all session: create a throwaway DB with a PDO `CREATE DATABASE`, then run artisan with `DB_DATABASE=<name>` in the environment, then `DROP DATABASE`. To serve it: `DB_DATABASE=<name> APP_URL=http://127.0.0.1:<port> php artisan serve --port=<port>`, log in as `test@example.com` / `1234`. PHP's dev server is single-threaded, so the first view of a sheet (building a 3072 px preview of a roughly 100 MP image) blocks other requests.
- Real-job sheet images (1.3 GB) are in git-ignored `storage/app/public/digitisation/`. `python fetch_models.py --digitisation-samples` needs a Hugging Face login; the previous session downloaded `BlueSR/HerbaScan_Weights/dataset30-seed.zip` anonymously with `hf_hub_download(..., token=False)` because an expired stored token gave a 401.
- Assets: `npm run build` (about 1 minute). `public/hot` was stale and is gone; `npm run dev` recreates it. With no `hot` file, Laravel serves `public/build`. A background `npm run build` while tests run makes unrelated tests fail with "Vite manifest not found"; do not overlap them.
- Browser checks used `playwright-cli` (open, `fill`, `screenshot "<css selector>"`, `resize 1920 1080`). Screenshots are in `docs/figures/`.

## Verification (last run)

- `php artisan test`: **690 passed** (3103 assertions) on the final tree. `npx tsc --noEmit` clean; the new files are ESLint clean (`species.tsx`, `species-detail.tsx` and `map.tsx` have older `import/order` and similar errors, none new). Pint passes on the files this work touched, except `PlantMeasurementAggregationService.php`, which is CRLF in the working copy (Pint would rewrite its line endings).
- Tests of this work: `MeasurementComponentTypeTest`, `LeafComparisonTest`, `SpeciesCompareTest`, `FigureSheetsTest`, `MapApproximateTest`, `tests/Unit/SheetLocationTest.php`, `SpeciesBrowseTest`.
- Rule check on the seeded data: PHP and Python both flag 2,994 of 6,362 sheets with coordinates; a throwaway database seeded with `PaperFigureSeeder` shows 152 *oblongifolius* and 112 *confertus* sheets on the map (92 and 40 distinct coordinates).

## Gotchas learned (save yourself the time)

- Git Bash heredocs containing apostrophes and `\U` in Python source repeatedly broke; write scripts with the Write tool into the session scratchpad and run them.
- Files are a mix of CRLF and LF (`core.autocrlf=true`); `sed` anchors with `$` fail on CRLF. Use Python (`newline=''`, normalise) or the Edit tool.
- Laravel is configured with `CarbonImmutable`: type-hint `CarbonInterface`, not `Carbon`, and `instanceof CarbonInterface` for date comparisons.
- Pest helper functions are global across test files: give each file's helpers a unique prefix (`cmpSheet`, `figJob`). `withoutVite()` must be called inside a test or `beforeEach`, not from a global helper. Tests that seed mock sheets must reset the `plant_species` and `institutions` id sequences (see `MapApproximateTest`).
- `tests/Unit` does not boot Laravel (no `base_path()` etc.), so `SheetLocation` finds its data with `dirname(__DIR__, 2)`.
- A commit must never include the user's staged files; check `git diff --cached --name-only` first and commit by explicit path.
