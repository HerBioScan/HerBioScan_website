# Paper figure: sheet lists, download, upload, link

Panel B: *Dipterocarpus oblongifolius*, Peninsular Malaysia vs Sarawak. Panel C: *D. oblongifolius* vs *D. confertus*.
Only real Herbascan measurements are shown, so the specimens are processed through the app and then linked to their GBIF records.

| File | What |
|---|---|
| `panel_B_sheets.csv`, `panel_C_sheets.csv` | the sheets to process. Panel C repeats Panel B's *oblongifolius* sheets (`notes`: "Panel B sheet, reused") and adds *D. confertus* |
| `build_sheet_lists.py` | writes both CSVs from the mock data and the GBIF API (rerun only to change the selection) |
| `download_images.py` | downloads the images to a folder outside the repo, as `<barcode>.jpg` |

Columns: `barcode, gbif_id, species, country, region, locality, year, collector, image_url, json_id, db_id`, then `latitude, longitude, coordinates_approximate, image_bytes, gbif_record_number, notes`.
`json_id` is the sheet id in `mock_data/herbarium_sheets.json`; `db_id` the row in a database seeded by `HerbariumSheetsSeeder` (blank: not among the seeded 500).
`region` is read from the locality text, else from the coordinates, else from GBIF's state (`app/Support/SheetLocation.php`; `build_sheet_lists.py` mirrors it).

## Steps

1. `python docs/paper-figure/download_images.py` (about 1.3 GB, safe to rerun).
2. Upload the images on `/digitisation`, one job per panel is fine: the leaves are attributed to the sheet of their own image.
   Keep the file names (`<barcode>.jpg`).
3. When the job has finished: `php artisan figure:link-sheets docs/paper-figure/panel_C_sheets.csv <external_job_id>`
   (Panel C's list contains Panel B's sheets, so one run covers both panels; `--dry-run` shows what would change).
   It sets species (replacing OCR), country, region, locality, coordinates, year, GBIF id and institution on each image's sheet, and reports images it could not match.
4. Open `/species/<plant_id>?compare_by=region&country=Malaysia&compare[]=Peninsular Malaysia&compare[]=Sarawak` (*D. oblongifolius* is plant_id 45 in the seeded catalogue).

## Selection rules

- Harvard (A) sheets only: 50 MP scans with a ruler; the other hosts serve about 2 MP.
- No arboretum, garden, cultivated, planted or campus material (Kepong, FRI, Semengoh, U. Malaya ...), judged from the row and from the GBIF locality, habitat and remarks.
- One sheet per gathering (same collector and number, or same collector, date and place); sheets that may still share a tree are flagged in `notes`.
- GBIF's state must agree with the region; localities that cannot be read are skipped.
