# Page audit: Manual Annotation (`/manual-annotation`)

Same format as [`dashboard.md`](dashboard.md). Shares the OCR/training-data domain
with [`labels.md`](labels.md) (same `herbarium_sheets` table, same S3-presigned-URL
pattern) but is a standalone manual-labelling workspace, not reached from any
digitisation job flow except one deep link (see below).

- **Route**: `Route::get('/manual-annotation', [AnnotationController::class, 'index'])->name('annotation')` —
  [`routes/web.php:111`](../../herbarium_digitisation/routes/web.php#L111), inside the
  plain `auth` group opened at
  [`routes/web.php:34`](../../herbarium_digitisation/routes/web.php#L34) — **not**
  admin-gated, despite the component's default export being named `AdminAnnotate`
  ([`annotate.tsx:941`](../../herbarium_digitisation/resources/js/pages/user/annotate.tsx#L941)) —
  a leftover naming artifact, not a real admin check (confirmed: no `is_admin`
  middleware anywhere near this route).
- **Component**: [`resources/js/pages/user/annotate.tsx`](../../herbarium_digitisation/resources/js/pages/user/annotate.tsx)
  — 2460 lines. Five internal "screens" in one component: `landing` / `editor`
  (single or batch-import mode) / `list` / `jobs` / `job` (one screen per batch's
  guided fill-in-the-blank session).
- **Controllers**: [`app/Http/Controllers/AnnotationController.php`](../../herbarium_digitisation/app/Http/Controllers/AnnotationController.php)
  (single annotations: CRUD + both export endpoints) and
  [`app/Http/Controllers/AnnotationBatchController.php`](../../herbarium_digitisation/app/Http/Controllers/AnnotationBatchController.php)
  (batches/"jobs": CRUD + per-entry upload). Two separate controllers behind one page.

**What's actually being annotated**: an `OcrAnnotation` row — raw OCR text plus a
structured `edited_details` JSON blob (species/genus/family/country/region/
locality/elevation/coordinates/institution/collector/collection_date — the 12
`FIELD_KEYS` at
[`AnnotationController.php:23-26`](../../herbarium_digitisation/app/Http/Controllers/AnnotationController.php#L23))
and up to two images (`original`/`concat`). Not raw OCR correction of a live
digitisation job — this is a separate, independently-created record that *can*
optionally be pushed onto a real `herbarium_sheets` row if it was opened via a
specimen deep link (see deep-dive).

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load]
  --> GET /manual-annotation (?sheet_id= optional)
  --> AnnotationController::index()  [AnnotationController.php:31]
        |-- annotations: OcrAnnotation::where(status='saved')->latest()->get()  [Postgres]
               -- NOT scoped to the current user -- every user's saved standalone
                  annotations are listed for every other user, see Failure #1
        |-- batches: AnnotationBatch::summariesFor($userId)  [Postgres] -- IS scoped
               to owner_id (AnnotationBatch.php:50-54)
        |-- openAnnotation: only if ?sheet_id= present --> openOrCreateForSheet()
               [AnnotationController.php:65] -- finds or creates a draft OcrAnnotation
               prefilled from the HerbariumSheets row + its sourceImage's raw OCR text
  --> Inertia props {annotations, batches, openAnnotation}
  --> screen = 'editor' if openAnnotation present, else 'landing'

[Landing -> "View all annotations" card]
  --> screen = 'list' -- renders the `annotations` prop already loaded, no new fetch

[List screen -> "Edit" pencil icon]
  --> GET /api/annotations/{id}  --> AnnotationController::show()  [line 107]
        -- authorizeBatchOwner(): only enforced if the annotation HAS a batch_id;
           a standalone annotation (batch_id null) has NO per-user check at all
  --> applyAnnotationDetail()  --> editor form fields + image previews
        (image URLs are presigned [SeaweedFS/S3, 15-min expiry], AnnotationController.php:130,133)

[Editor -> "Save"/"Update"]
  --> POST/PUT /api/annotations[/{id}]  (throttle:120,1)
  --> AnnotationController::store()/update()  [lines 342, 400]
        -- update() re-checks authorizeBatchOwner() (same gap as show())
        -- image replace/remove: old S3 object deleted only on a successful new
           upload or an explicit remove flag
  --> if status becomes 'saved' AND herbarium_sheet_id is set:
        syncToHerbariumSheet()  [line 500] -- feeds into:
          |-- diffs each mapped field against the live HerbariumSheets row [Postgres]
          |-- only changed, non-blank fields are written -- a blank field never
                 clears existing sheet data
          |-- on any real change: HerbariumSheetEdit::create() logs an audit row
                 [Postgres, herbarium_sheet_edits] with old/new per column
          |-- the OcrAnnotation row is then DELETED -- it was only a staging copy,
                 see deep-dive
  --> router.visit('/species?tab=specimens&highlight={sheetId}&saved=1')  -- only
         when opened via a sheet deep link; otherwise resets form / goes to `list`

[Landing -> "Batches" card -> "Upload Batch" (webkitdirectory folder picker)]
  --> parseBatchFolder() groups selected files by folder, requiring a raw_ocr.txt
         per folder [annotate.tsx:75]
  --> startBatchUpload()  [lib/annotationBatchUploadManager, not traced in depth here]
        |-- POST /api/annotation-batches  --> AnnotationBatchController::store()  [line 31]
               -- creates the AnnotationBatch row (owner_id = current user) BEFORE
                  any entry upload, so the batch has a stable id to upload against
        |-- per folder: POST /api/annotation-batches/{batch}/entries  (throttle:300,1)
               --> AnnotationBatchController::storeEntry()  [line 77]
               -- authorizeOwner() enforced here -- batches ARE owner-scoped
                  (contrast with standalone annotations above)
               -- firstOrNew() keyed on (batch_id, source_filename) -- re-uploading
                  the same folder path updates in place rather than duplicating

[Jobs screen -> open a batch -> "job" screen]
  --> GET /api/annotation-batches/{id}  --> AnnotationBatchController::show()  [line 50]
        -- authorizeOwner() enforced
  --> walks entries one at a time via GET /api/annotations/{id} (same show() as above)
  --> 1.5s-debounced autosave: PUT /api/annotations/{id} with no `status` field
         (stays 'draft' until the operator explicitly marks it saved)
  --> "Mark saved, next" --> handleSave() with status='saved' --> finishJobEntry()
         advances to the next unsaved draft automatically

[List screen -> "Download all" / per-row download icon]
  --> GET /api/annotations/export  or  /api/annotations/{id}/export
  --> AnnotationController::export()/exportOne()  [lines 145, 285]
        -- export(): zips EVERY 'saved' annotation app-wide (not scoped to the
           viewing user -- consistent with the unscoped list, see Failure #1)
        -- exportOne(): single annotation as pretty JSON, Content-Disposition attachment
  --> buildAnnotationsZip()  [line 197] -- one folder per annotation: raw_ocr.txt +
         raw_ocr_cleaned.txt (currently byte-identical, see Failure #3) + labels.json
         + original/concat images fetched fresh from S3 -- built in storage/app/tmp,
         streamed, then deleted (deleteFileAfterSend)

[Jobs screen -> batch row "Download" icon]
  --> GET /api/annotation-batches/{id}/export  --> AnnotationController::exportBatch()  [line 168]
        -- explicit owner_id check inline (same pattern as AnnotationBatchController)
        -- same buildAnnotationsZip(), scoped to that batch's 'saved' entries only
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Landing menu (3 cards) | `annotations.length` / `batches.length` props | Static counts, no extra fetch |
| Editor — single mode | `openAnnotation` prop or `GET /api/annotations/{id}` | See graph — ownership gap on standalone rows |
| Editor — batch-import mode | Client-only `parseBatchFolder()` over `<input webkitdirectory>` | No server round-trip until "Upload Batch" |
| Annotations list table | `annotations` Inertia prop, reloaded via `router.reload({only:['annotations']})` | Unscoped app-wide list — see Failure #1 |
| Batches ("jobs") list table | `batches` Inertia prop | Owner-scoped (`AnnotationBatch::summariesFor`) |
| Job workspace (guided fill-in) | `GET /api/annotation-batches/{id}` + per-entry `GET /api/annotations/{id}` | Owner-checked at both levels |
| Export preview modal | Client-computed from already-loaded `annotations` prop, mirroring `annotationZipFolder()` server logic | Pure preview — actual zip is built fresh server-side on download, not from this preview |
| Coordinate picker field | Lazy-loaded `CoordinatePicker` (leaflet + bundled world-atlas basemap) | Same bundled-basemap approach as `map.tsx`; only loads once the field renders |

## Deep-dive: two ownership models on one page

| | Standalone annotation (`batch_id` null) | Batch-linked annotation / the batch itself |
| --- | --- | --- |
| List visibility | **Every** authenticated user sees **every** other user's saved standalone annotations (`index()`'s query has no `annotator_id` filter) | Only the batch's own `owner_id` sees it (`summariesFor()`) |
| Read (`show`)/Update/Delete/`exportOne` | `authorizeBatchOwner()` short-circuits to "allow" whenever `batch_id === null` ([`AnnotationController.php:621-625`](../../herbarium_digitisation/app/Http/Controllers/AnnotationController.php#L621)) — **any signed-in user can view, edit, or delete any other user's standalone annotation by guessing/incrementing its numeric id** | `authorizeOwner()`/`authorizeBatchOwner()` both check `owner_id === current user` and 403 otherwise |
| Full export | `export()` zips every saved annotation app-wide, regardless of who's downloading | `exportBatch()` explicitly checks `owner_id` first |

> **Update (role split):** for `junior_botanist` (`User::canViewSharedJobs()` is false), `index()`, `export()`, `openOrCreateForSheet()` and `authorizeBatchOwner()` are limited to `annotator_id === current user`. Senior botanists and admins keep the behaviour in this table.

This is explicitly a **design choice captured in a comment**, not an oversight that
slipped through: `authorizeBatchOwner()`'s own docblock says "standalone annotations
stay open to everyone **as before**"
([line 618](../../herbarium_digitisation/app/Http/Controllers/AnnotationController.php#L618)) —
i.e. this page predates the batch/ownership feature and the batch work was added
without retrofitting the same scoping onto the original standalone flow. Functionally
this means the shared "Annotations" list and its export are effectively a
collaborative/shared workspace for all users, while batches are private per-uploader —
worth confirming with the team whether that split is actually intended for a feature
that writes real `herbarium_sheets` corrections (see dataflow: a standalone
annotation CAN be linked to a sheet via `?sheet_id=` and sync on save).

## Failure cases (verified, not hypothetical)

1. **No per-user ownership check on any standalone annotation.** Confirmed by reading
   `authorizeBatchOwner()` ([`AnnotationController.php:621-631`](../../herbarium_digitisation/app/Http/Controllers/AnnotationController.php#L621)) —
   it returns immediately (no check at all) whenever `annotation.batch_id === null`.
   Combined with `index()`'s unscoped query, any authenticated user can list, open,
   edit, or delete (`destroy()`, line 600) any other user's non-batch annotation —
   including one that still has a pending link to a real `herbarium_sheets` row via
   `?sheet_id=`. Reasoned from code, not reproduced live over HTTP.
2. **Export zip-building silently drops images on a storage read failure.**
   `addStoredImageToZip()` ([lines 263-280](../../herbarium_digitisation/app/Http/Controllers/AnnotationController.php#L263))
   catches any `\Throwable` from `Storage::disk('s3')->get()` and just returns —
   the zip still downloads successfully, just missing that image, with no warning
   to the user that anything was skipped. Reasoned from code, not reproduced live.
3. **`raw_ocr.txt` and `raw_ocr_cleaned.txt` in every export are byte-identical.**
   `buildAnnotationsZip()` writes `$annotation->raw_ocr_text` to both filenames
   unchanged ([lines 212-213](../../herbarium_digitisation/app/Http/Controllers/AnnotationController.php#L212)) —
   there is no actual cleaning step; the "cleaned" file is a verbatim duplicate.
   Confirmed from code (no distinct source for the second write).
4. **Un-flushed autosave can be lost on a hard page close.** The job workspace's
   autosave is a 1.5s debounce on every keystroke
   ([`annotate.tsx:1392-1397`](../../herbarium_digitisation/resources/js/pages/user/annotate.tsx#L1392)),
   and the `beforeunload` warning only fires while `hasUnsavedJobEdits` is already
   true — a user who types and closes the tab inside that 1.5s window loses the
   edit with no warning dialog, since the debounce timer never got to fire.
   Reasoned from code, not reproduced live.
5. **A reduced/unparseable `collection_date` is silently dropped, not rejected.**
   `syncToHerbariumSheet()`'s `PartialDate::parse()` call
   ([lines 527-535](../../herbarium_digitisation/app/Http/Controllers/AnnotationController.php#L527))
   `unset()`s the field entirely on a parse failure rather than surfacing a
   validation error — the rest of the sync proceeds and reports success, with that
   one field quietly never reaching the sheet. Reasoned from code, not reproduced live.

**Not a finding**: the `2026_10_19_000000_drop_pcd_labelling_and_retraining` migration
(which archived and dropped `pcd_images`/`pcd_annotations`/`pcd_retrain_runs` and two
`extract_job_images` columns) is a **fully separate, unrelated feature** — a
bounding-box plant-component-detector labelling/retraining tool, not this manual
OCR-field annotation workspace. Neither `AnnotationController.php` nor `annotate.tsx`
reference any of the dropped tables/columns, so there's no dangling reference to
report here.

## Shared chrome

Same `<AppSidebar />`/`<AppFooter />` as every other page — not re-traced here, see
[`dashboard.md`](dashboard.md).
