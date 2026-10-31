# Page audit: Digitisation Review (`/digitisation1`)

Same format as [`dashboard.md`](dashboard.md). Companion to [`DATAFLOW.md`](../DATAFLOW.md)
§1 steps 4-6 (dual OCR/HerbaScan submission → human review/edit → publish to
`herbarium_sheets`) and [`MODULE_ARCHITECTURE/DIGITISATION_PIPELINE.md`](../MODULE_ARCHITECTURE/DIGITISATION_PIPELINE.md),
[`MODULE_ARCHITECTURE/HERBASCAN.md`](../MODULE_ARCHITECTURE/HERBASCAN.md),
[`MODULE_ARCHITECTURE/COLOUR_CORRECTION.md`](../MODULE_ARCHITECTURE/COLOUR_CORRECTION.md).
This is the **review + edit + publish** page one step downstream of
[`digitisation.md`](digitisation.md) — that page's "Next Step" submits the batch and
navigates here with `?job_id=...`. Besides that page, three others also link into this
one with the same query param: `job.tsx`, `job-review.tsx` (`/digitisation/review`), and
`segmentation-review.tsx` — none of those three are traced here, only the hand-off.

- **Route**: `Route::inertia('/digitisation1', 'user/digitisation1')` —
  [`routes/web.php:46`](../../herbarium_digitisation/routes/web.php#L46), inside the
  plain `auth` group (opens [`routes/web.php:34`](../../herbarium_digitisation/routes/web.php#L34)
  — a different, simpler group than `/digitisation`'s). **No controller, zero server
  props** — confirmed by the component's lack of any `usePage`/Inertia-props import; the
  job is identified purely by a `?job_id=` query string read client-side
  ([`digitisation1.tsx:2198-2201`](../../herbarium_digitisation/resources/js/pages/user/digitisation1.tsx#L2198)).
  **No ownership check anywhere on this page's API calls** — the `/api/digitisation/jobs/*`
  routes it calls sit in a separate `auth`-only group whose own comment says "Ownership is
  not checked here: any signed-in user can still reach any job"
  ([`routes/web.php:233-236`](../../herbarium_digitisation/routes/web.php#L233)) — see
  Failure #4.
- **Component**: [`resources/js/pages/user/digitisation1.tsx`](../../herbarium_digitisation/resources/js/pages/user/digitisation1.tsx)
  — 3934 lines, the largest page in the app. Per-image OCR field review/edit, original/
  colour-corrected image compare, HerbaScan measurement + segmentation-crop display, and
  the publish-to-`herbarium_sheets` save action.

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load, job_id read from ?job_id= query string]
  --> poll() loop starts immediately, every 4s while unresolved [digitisation1.tsx:2296-2445]
  --> GET /api/digitisation/jobs/{jobId}/ocr-results
  --> DigitisationController::ocrResults()  [DigitisationController.php:648]
  --> ExtractJob::with(['images' (ordered), 'images.herbariumSheet'])->where(...)->first()  [Postgres]
        <- 404 "Digitisation job not found" if missing
  --> images filtered to effectivelyAccepted() ONLY  [ExtractJobImage.php:122]
        -- IQC-rejected images never appear on this page at all, see table below
  --> per image: preview_url (thumbnail_path presigned [SeaweedFS] | imagePreview route
         fallback), full_url (imagePreview route), corrected_preview_url (correctedImagePreview
         route, only if cc_decision=='corrected'), ocr_text, llm_verified, editable_details
         (pre-extracted from ocr_llm_verified), rotation/accept-override fields,
         herbarium_sheet_id
  --> JSON {job_id, status fields for iqc/ocr/herbascan, images: [...]}
  --> setData() --> fetchOutputs() chained immediately after  [digitisation1.tsx:2324]

[fetchOutputs(), chained every poll cycle]
  --> GET /api/digitisation/jobs/{jobId}/outputs
  --> DigitisationController::outputs()  [DigitisationController.php:734]
  --> ExtractJob::with(['measurements', 'artifacts'])->where(...)->first()  [Postgres]
  --> joins measurements <-> ExtractJobComponent (by leaf_name) for review_status/class,
         rejects components marked 'deleted' in segmentation review
  --> builds segmentation_artifacts[]/plant_component_artifacts[] with preview_url pointing
         at the artifactPreview route (gated on artifact.isStored())
  --> segmentation_review: {sheets_total, sheets_unreviewed, url}
         -- url is null unless job.isViewableBy(current user) -- the ONE access check
            on this entire page, and it's informational-link-only, see Failure #4
  --> JSON {herbascan_status, measurements, segmentation_artifacts, plant_component_artifacts,
         segmentation_review}
  --> setOutputs() --> artifactsReadyRef updated (crops all non-'pending')

[poll() stall/continuation logic, after each cycle]  [digitisation1.tsx:2342-2443]
  --> ocrTerminal = ocr_status in {completed, failed}; leafTerminal = same for herbascan
  --> if a leg is active but neither terminal nor stalled for >10min (STALL_TIMEOUT_MS,
         digitisation1.tsx:162) -> mark it in stalledServices[] -> banner shown, and polling
         STOPS for good (both legs treated resolved once any stall fires)
        -- contrast with digitisation.md's IQC poll, which has NO such stall/cutoff
  --> else if herbascan just hit 'completed' but segmentation crops aren't all persisted yet
         (artifactsReadyRef false) -> keep polling up to 30 more cycles (~2min) waiting for
         PersistSegmentedArtifactsJob to finish writing crops
  --> else when both legs terminal -> polling stops cleanly

[User edits an OCR field / picks on CoordinatePicker / CollectionDatePicker]
  --> handleInputChange() / handleFieldValueChange()  [digitisation1.tsx:2771-2787]
  --> setFormData() -- pure client state; form is (re-)initialised from the server payload
         only when the "<image_id>:<ocr_status>" key changes [digitisation1.tsx:2715-2769],
         so an in-progress poll never clobbers an unsaved edit
  --> CoordinatePicker.onPick formats as "lat.toFixed(5), lng.toFixed(5)"
         [digitisation1.tsx:3334-3341] -- matches the backend's coordinate regex exactly,
         see deep dive below for what happens when a differently-formatted string doesn't

[User clicks "Save"]
  --> handleSave()  [digitisation1.tsx:2789]
  --> POST /api/digitisation/jobs/{jobId}/images/{imageId}/details  { editable_details: formData }
         -- whole form object resent every save, not a diff
  --> DigitisationController::saveImageDetails()  [DigitisationController.php:1018]
        --> ExtractJobImage.ocr_llm_verified['edited_details'] = normalized form  [Postgres]
        --> HerbariumSheetIngestionService::publishFromImage()  -- see deep dive below
  --> JSON {editable_details, llm_verified, herbarium_sheet_id, sheet_warning}
  --> optimistic patch of `data.images[imageId]`; formData re-synced from the response

[User clicks "Remove from herbarium sheets"]
  --> handleRemoveHerbariumSheet()  [digitisation1.tsx:2877]
  --> DELETE /api/digitisation/jobs/{jobId}/images/{imageId}/herbarium-sheet
  --> DigitisationController::removeHerbariumSheet()  [DigitisationController.php:1117]
  --> HerbariumSheetIngestionService::removeForImage() -- HerbariumSheets::where('source_image_id',...)->delete()  [Postgres]
  --> JSON {removed: bool} --> herbarium_sheet_id cleared client-side

[User opens the segmentation-review banner / "View in Gallery" button]
  --> router.visit(outputs.segmentation_review.url)  [digitisation1.tsx:3501] -- only rendered
         when that url is non-null, i.e. owner/admin -- goes to /digitisation/jobs/{id}/segmentation
  --> router.visit('/species?tab=specimens')  [digitisation1.tsx:3111] -- shown once
         workflowProgress.isCompleted, pure navigation, no data passed
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Status panel (IQC/OCR/HerbaScan state, elapsed time) | `GET /api/digitisation/jobs/{id}/ocr-results`, polled every 4s | Stops polling once both legs are terminal **or** a 10-minute stall is detected — see dataflow graph |
| Per-image gallery + original/corrected compare toggle | Same `ocr-results` payload (`preview_url`/`full_url`/`corrected_preview_url`) | Pure client toggle (`imageView` state) once the URLs are loaded — no extra fetch per toggle |
| OCR field editor (species, genus, locality, coordinates, etc.) | `editable_details` from `ocr-results`, edited client-side, saved via `POST .../details` | `CoordinatePicker` is lazy-loaded (`React.lazy`, [`digitisation1.tsx:42`](../../herbarium_digitisation/resources/js/pages/user/digitisation1.tsx#L42)) specifically so leaflet + the ~450KB world-atlas basemap aren't pulled in for reviewers who never open the map; `CollectionDatePicker` uses Y/M/D selects rather than free text because `herbarium_sheets.collection_date` has no partial-date column type ([`digitisation1.tsx:3311-3317`](../../herbarium_digitisation/resources/js/pages/user/digitisation1.tsx#L3311)) |
| Raw OCR text panel | Same `ocr-results` payload (`ocr_text`) | Read-only, pre-classifier GLM-OCR string |
| Measurements table | `GET /api/digitisation/jobs/{id}/outputs` | Joined server-side against segmentation-review edits; deleted components are hidden, not just flagged |
| Segmentation / plant-component crop gallery | Same `outputs` payload, each crop's `preview_url` → `artifactPreview` route | Streamed from Laravel-managed storage (not presigned S3 directly), gated on `artifact.isStored()` |
| Segmentation-review banner | Same `outputs` payload (`segmentation_review.{sheets_total,sheets_unreviewed,url}`) | Banner (and its button) only renders when `url` is non-null, i.e. the current user owns the job or is admin — the one access check on this page, see Failure #4 |
| "Save" / "Remove from herbarium sheets" buttons | `POST .../details` / `DELETE .../herbarium-sheet` | See dataflow graph and the deep dive below |
| "View in Gallery" button | Pure navigation to `/species?tab=specimens` | Shown only once `workflowProgress.isCompleted`; no job data carried over |
| Workflow stepper | `buildMainWorkflowProgress()`/`normalizeWorkflowStatus()`, computed client-side from the polled status fields | Same helper lib digitisation.tsx uses — not a separate fetch |

## Deep dive: `POST .../images/{imageId}/details` → `publishFromImage()`

[`DigitisationController::saveImageDetails()`](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L1018)
is the page's one write path into `herbarium_sheets`, and it runs on **every** click of
Save, not just a final "publish" step:

- The whole `editable_details` object is validated as `required|array` (no per-field
  validation at all — any string value for any key is accepted), normalized, and merged
  into `ExtractJobImage.ocr_llm_verified['edited_details']`.
- [`HerbariumSheetIngestionService::publishFromImage()`](../../herbarium_digitisation/app/Services/HerbariumSheetIngestionService.php#L29)
  then unconditionally `updateOrCreate`s the `herbarium_sheets` row keyed on
  `source_image_id` — even if every field is blank, a row is created (just with fewer
  attributes, since they're built via `array_filter` dropping nulls).
- **Species**: `PlantSpeciesResolutionService::resolveOrCreate()`
  ([`PlantSpeciesResolutionService.php:19`](../../herbarium_digitisation/app/Services/PlantSpeciesResolutionService.php#L19))
  looks up the typed species/genus against the local `wfo_names` table (not a live network
  call), and will register a brand-new catalog entry if WFO itself recognizes the name —
  it only returns null (leaving `plant_id` untouched on an update) when WFO doesn't
  recognize the string at all, surfaced as `sheet_warning` in the save response.
- **Coordinates**: parsed from the `coordinates` field by a regex expecting
  `<number>[,\s]+<number>` ([`HerbariumSheetIngestionService.php:115`](../../herbarium_digitisation/app/Services/HerbariumSheetIngestionService.php#L115)).
  The frontend's `CoordinatePicker` always emits a string in exactly that shape, so a
  map-picked coordinate always parses. A **free-typed** value in any other shape (e.g.
  with `°`/`N`/`S`/`E`/`W`, or whatever GLM-OCR itself produced verbatim) silently fails
  the regex and falls through to `GeonamePlaceLookupService::resolveCoordinatesFromFields()`
  — which only tries the `region` then `locality` fields, and is hardcoded to
  `countryCode = 'MY'` ([`GeonamePlaceLookupService.php:83`](../../herbarium_digitisation/app/Services/GeonamePlaceLookupService.php#L83))
  with no override passed from this call site. A specimen collected outside Malaysia with
  unparseable coordinates and a locality/region that happens to collide with a Malaysian
  place name would silently geocode to the wrong country; one with no such collision just
  gets `latitude`/`longitude` left null.
- **Date**: `PartialDate::parse()` on the `collection_date` field — not re-derived here,
  see that class if full/partial-date precision matters.
- The response always includes the *current* `editable_details`/`llm_verified`/
  `herbarium_sheet_id`, which the frontend uses to resync `formData` — so a save that hit
  the WFO-unrecognized-species warning still shows the typed text back (not silently
  reverted), with the warning surfaced as plain text next to the Save button.

## Failure cases (verified, not hypothetical)

1. **IQC-rejected images are invisible on this page, with no way to recover them here.**
   `ocrResults()`'s `images` list is filtered to `effectivelyAccepted()` only
   ([`DigitisationController.php:664`](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L664)).
   Unlike `/digitisation`, this page has no rotate/force-accept control at all (no `PATCH
   .../correction` call anywhere in `digitisation1.tsx`) — a mis-rejected image can only be
   recovered by going back to the upload page before submission, not from here.
2. **A stuck OCR/HerbaScan job surfaces a visible stall banner after 10 minutes, and then
   polling stops entirely.** `STALL_TIMEOUT_MS = 10 * 60 * 1000`
   ([`digitisation1.tsx:162`](../../herbarium_digitisation/resources/js/pages/user/digitisation1.tsx#L162))
   — once tripped, `stallDetectedRef.current` makes both legs count as "resolved" in the
   poll loop's continuation check, so the 4-second `setTimeout` chain is never rescheduled.
   If the backend job genuinely finishes two minutes later, the UI never finds out without
   a manual page refresh. This is a real improvement over `/digitisation`'s IQC poll, which
   has no stall detection at all ([`digitisation.md`](digitisation.md) Failure #2) — but
   it trades "poll forever" for "give up and go silent."
3. **`saveImageDetails()` has no field-level validation.** Only `editable_details` being
   present and an array is checked
   ([`DigitisationController.php:1020-1022`](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L1020));
   any string can be saved to any field, including `collection_date` or `coordinates` in a
   format nothing downstream can parse — not reproduced live, but unambiguous from the
   code: a malformed save never 422s, it just silently produces a `herbarium_sheets` row
   with those columns left null.
4. **No ownership/authorization check on any endpoint this page calls, except the
   segmentation-review link.** The `/api/digitisation/jobs/*` route group's own comment
   states this is intentional ("any signed-in user can still reach any job")
   ([`routes/web.php:233-236`](../../herbarium_digitisation/routes/web.php#L233)) — so any
   authenticated user who knows or guesses an `external_job_id` can view, edit, save, or
   delete the herbarium-sheet link for *any other user's* digitisation job from this page.
   The one exception is `segmentation_review.url`, which is null unless
   `job.isViewableBy($request->user())`
   ([`DigitisationController.php:726`](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L726)) —
   but that only hides a link; it doesn't restrict any of this page's own API calls.
5. **Segmentation-crop gallery can show "no measurements" even once HerbaScan is
   "completed."** `herbascan_status` turns `completed` before `PersistSegmentedArtifactsJob`
   has finished writing crops (comment at
   [`digitisation1.tsx:2231-2233`](../../herbarium_digitisation/resources/js/pages/user/digitisation1.tsx#L2231)),
   handled by polling up to 30 extra cycles (~2 minutes) — if that job takes longer than 2
   minutes to drain (e.g. many large sheets), polling gives up with `artifactsReadyRef`
   still false and the gallery is left showing whatever partial set last loaded, with no
   further automatic refresh.

## Shared chrome

Same `<AppSidebar />`/`<AppFooter />` as every other page — not re-traced here, see
[`dashboard.md`](dashboard.md).
