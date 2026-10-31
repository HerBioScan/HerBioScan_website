# Page audit: Digitisation Upload (`/digitisation`)

Same format as [`dashboard.md`](dashboard.md). Companion to [`DATAFLOW.md`](../DATAFLOW.md)
§1 (specimen digitisation: upload → IQC → CC → dual OCR/HerbaScan submission) and
[`MODULE_ARCHITECTURE/DIGITISATION_PIPELINE.md`](../MODULE_ARCHITECTURE/DIGITISATION_PIPELINE.md),
[`MODULE_ARCHITECTURE/IMAGE_QUALITY_CHECK.md`](../MODULE_ARCHITECTURE/IMAGE_QUALITY_CHECK.md),
[`MODULE_ARCHITECTURE/COLOUR_CORRECTION.md`](../MODULE_ARCHITECTURE/COLOUR_CORRECTION.md).
This is the **upload + quality-check** page only — the OCR/HerbaScan review+edit page
this one hands off to is `/digitisation1`, covered in [`digitisation1.md`](digitisation1.md).

- **Route**: `GET /digitisation` → `DigitisationController::index()` —
  [`routes/web.php:237`](../../herbarium_digitisation/routes/web.php#L237), inside an
  `auth`-only group (opens [`routes/web.php:236`](../../herbarium_digitisation/routes/web.php#L236)).
  **Does carry server-side Inertia props** (unlike dashboard/species-distribution):
  `jobs` (paginated job history), `pipelineSettings`, `isAdmin` (hardcoded `false`),
  `userId` (hardcoded `0`) — [`DigitisationController.php:57-89`](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L57).
- **Component**: [`resources/js/pages/user/digitisation.tsx`](../../herbarium_digitisation/resources/js/pages/user/digitisation.tsx)
  — single-run upload UI (drag-drop/file-picker, phone-QR handoff, per-image IQC
  status/rotation controls). **Only reads `pipelineSettings` and `auth` from Inertia
  props** — its own `PageProps` type ([line 493](../../herbarium_digitisation/resources/js/pages/user/digitisation.tsx#L493))
  declares nothing else. Everything else is client-fetched after mount or kept in
  local component state (uploaded files are never round-tripped for preview — see
  table below).

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load]
  --> GET /digitisation
  --> DigitisationController::index()
  --> ExtractJob::orderByDesc('created_at')->paginate(15)  [Postgres]
  --> Inertia props {jobs, pipelineSettings, isAdmin: false, userId: 0}
  --> pipelineSettings drives the 4 PipelineStagePill badges (IQC/CC/OCR/HerbaScan on/off)
        -- `jobs`, `isAdmin`, `userId` are built server-side every load but NEVER READ by
           digitisation.tsx (PageProps type omits them) -- dead prop, see table below

[User picks/drops image files]
  --> stageFiles() [digitisation.tsx:1212]
        -- filterImages() [lib/imageFiles.ts:15] -- extension allow-list + 50MB/file client cap
  --> images[] preview via URL.createObjectURL(file) -- local blob, never uploaded for preview
  --> submitForIqc() [digitisation.tsx:1073]
        -- splits files into chunks of <=10 files / ~30MB each [digitisation.tsx:1100-1110]
           (comment: "XAMPP caps a request at 20 files / 40 MB" -- see Failure #3)
  --> POST /digitisation  (one request per chunk: run_name, finalize, job_id?, files[])
  --> DigitisationController::store()  [DigitisationController.php:220]
        -- SubmitDigitisationJobRequest validates: files[] mimes:jpg,jpeg,png,tiff,tif,
           max:51200KB each, max:10 files; run_name required
        |-- no job_id -> DigitisationIngestionService::createJob()  [Postgres: extract_jobs row]
        |-- job_id given -> ExtractJob::where(...)->where('iqc_status','pending')->firstOrFail()
               <- throws uncaught outside the try/catch below if the job already left
                  'pending' (e.g. a race with finalize), see Failure #1
  --> DigitisationIngestionService::storeFiles()  [disk, via UploadStorageService]
  --> if finalize=='1' (last chunk only): startPipeline() [DigitisationIngestionService.php:86]
        |-- IQC enabled -> DispatchImageQualityCheckJob::dispatch()->onQueue('iqc')  -- async,
               full callback contract: IMAGE_QUALITY_CHECK.md
        |-- IQC disabled -> autoAcceptWithoutIqc() [line 113] -- marks every image accepted
               immediately, then calls dispatchColourCorrection() [line 145] directly
  --> JSON {message, job_id}
  --> setCurrentJobId(job_id) --> pollIqcStatus(job_id, activeSlots) starts

[pollIqcStatus polling loop -- every 2s while a job is open] [digitisation.tsx:870-1071]
  --> GET /api/digitisation/jobs/{externalJobId}/status
  --> DigitisationController::status()  [DigitisationController.php:283]
  --> ExtractJob::with('images')->where('external_job_id', $id)->first()  [Postgres]
        <- 404 "Digitisation job not found" if missing (not reachable in the normal flow)
  --> JSON {iqc_status, ocr_status, herbascan_status, images: [{image_id, iqc_decision,
         iqc_reasons, user_override_decision, normalized_rotation, manual_rotation,
         effective_rotation, cc_status, ...}]}
  --> per-slot state: setSlotStates / setSlotFailureStages / setSlotRotationCorrections /
         setWorkflowSnapshot etc.
  --> on iqc_status in {completed, failed}: stopPolling(), build accept/reject summary banner
        -- no stuck-detection for this leg -- see Failure #2

[User clicks rotate / force-accept on the active image]
  --> patchImageCorrection() [digitisation.tsx:719]
  --> PATCH /api/digitisation/jobs/{externalJobId}/images/{imageId}/correction
  --> DigitisationController::saveImageCorrection()  [DigitisationController.php:1069]
        -- validates rotation in {0,90,180,270}, override_decision in {accept,reject}
  --> ExtractJobImage::update({manual_rotation?, user_override_decision?})  [Postgres]
  --> JSON {manual_rotation, override_decision, effective_rotation}
  --> slot state updated optimistically; rotation is a pure CSS transform client-side,
         force-accept flips the slot's badge to "accepted" immediately

[User clicks "Upload from Phone"]
  --> GET /api/mobile-scan-link
  --> MobileScanController::link()  [MobileScanController.php:27]
        -- URL::temporarySignedRoute('mobile.scan', +60min, {uid: current user})
  --> JSON {url, expires_in}
  --> QRCode.toDataURL(url) rendered in the dialog [digitisation.tsx:647]
  --> Echo/Reverb private channel `mobile-scan.user.{id}` [digitisation.tsx:569-598]
        -- listens for `MobileScanStatusUpdated` {photo_count, thumbnail}, pushed when the
           phone (at the separately-routed, signed `/scan` page) uploads a photo --
           phone-side flow is a different route/page, out of scope here
  --> "Capture from here" --> POST /api/mobile-scan-link/capture
        -- MobileScanController::requestCapture()  -- fire-and-forget command; the phone
           picks it up on its own ~1s poll, response body is not consumed

[User clicks "Next Step" once >=1 image is accepted]
  --> POST /api/digitisation/jobs/{externalJobId}/submit
  --> DigitisationController::submitAcceptedBatch()  [DigitisationController.php:483]
        -- guard: 422 if iqc_status != 'completed'
        -- guard: 200 no-op if progress_step already contains 'submitted' (re-click safe)
        -- acceptedImages = images.filter(effectivelyAccepted())  [ExtractJobImage.php:122]
               (user_override_decision overrides accepted_for_submission either way)
        -- dual, independently-failable submission to OcrPipelineService + HerbascanService
               -- full trace out of scope here: DATAFLOW.md §1 step 4,
                  DIGITISATION_PIPELINE.md, HERBASCAN.md
  --> JSON {message, rejected_images: [], warnings: []}
  --> status banner shows any rejected/warning text
  --> router.visit('/digitisation1?job_id=...')  [digitisation.tsx:1383] -- hands off to the
         review page, see digitisation1.md
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Pipeline-stage pills (IQC/CC/OCR/HerbaScan on/off) | Inertia prop `pipelineSettings` from `index()` | Reflects admin toggles (`PipelineSetting::iqcEnabled()` etc., [`PipelineSetting.php:41-58`](../../herbarium_digitisation/app/Models/PipelineSetting.php#L41)) — no client fetch needed, set once at page load |
| `jobs` / `isAdmin` / `userId` Inertia props | Built every load by `index()` (`ExtractJob::paginate(15)`) | **Dead data** — `digitisation.tsx`'s `PageProps` type never declares these, so the paginated job-history query (up to 15 rows) runs on every visit and is discarded; same unused-payload pattern as the homepage's unread `recent` field ([`dashboard.md`](dashboard.md)) |
| Workflow stepper | `buildMainWorkflowProgress()`, computed client-side from `workflowSnapshot` state | Derived from the same polling data traced below, not a separate fetch |
| Image preview + thumbnails | `URL.createObjectURL(file)` on the locally picked/dropped `File` objects | Pure client state — the preview never round-trips through the server |
| Quality-check badge, rotation controls, force-accept | `GET /api/digitisation/jobs/{id}/status`, polled every 2s | See dataflow graph and deep dive below |
| "Upload from Phone" QR dialog + live status | `GET /api/mobile-scan-link` + Echo/Reverb `mobile-scan.user.{id}` channel | See dataflow graph — the phone-side capture page itself is a separate route, not traced here |
| Drag-drop / file-picker upload | `POST /digitisation` (chunked, ≤10 files/request) | See dataflow graph |
| "Next Step" submit | `POST /api/digitisation/jobs/{id}/submit` | Hands off to `/digitisation1` on success |
| Run-name input, zoom/pan controls | Pure client state | No backend involvement |

## Deep dive: `POST /api/digitisation/jobs/{id}/submit`

[`DigitisationController::submitAcceptedBatch()`](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L483)
is the boundary this page actually crosses into the OCR/HerbaScan world (the rest of that
world is `digitisation1.md`'s territory):
- Two guard clauses before anything is sent: `iqc_status` must be `'completed'` (422
  `"Quality check is not completed yet."`), and if `progress_step` already contains
  `'submitted'` it returns `200` with `"This batch has already been submitted."` instead
  of re-submitting — safe against a double-click or a page refresh re-firing "Next Step".
- Accepted images are **not** `accepted_for_submission` directly — they're whatever
  [`ExtractJobImage::effectivelyAccepted()`](../../herbarium_digitisation/app/Models/ExtractJobImage.php#L122)
  resolves to: a `user_override_decision` of `accept`/`reject` always wins over the IQC
  service's own `accepted_for_submission` flag.
- OCR and HerbaScan are two **independently toggleable, independently failable** legs
  (`PipelineSetting::ocrEnabled()`/`herbascanEnabled()`) — a thrown exception from one
  leg's `submitStoredImages()` call is caught and downgraded to a `warnings[]` string in
  the JSON response rather than aborting the request, so a down OCR microservice never
  blocks HerbaScan (or vice versa). `digitisation.tsx` just concatenates whatever
  `warnings`/`rejected_images` come back into the status banner before navigating away.

## Failure cases (verified, not hypothetical)

1. **A late/out-of-order upload chunk can 404 instead of failing gracefully.** The
   `job_id` continuation lookup — `ExtractJob::where(...)->where('iqc_status', 'pending')->firstOrFail()`
   ([`DigitisationController.php:227-230`](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L227))
   — sits **before** the `try`/`catch` that wraps `storeFiles()`/`startPipeline()`
   ([line 240](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L240)).
   If a later chunk of the same batch arrives after the job's `iqc_status` has already
   left `'pending'` (e.g. the finalizing chunk was processed out of order, or IQC was
   disabled and `autoAcceptWithoutIqc()` already flipped it to `'completed'`), Laravel's
   `ModelNotFoundException` propagates uncaught, producing a generic framework 404 JSON
   response rather than the friendly `{message}` shape every other failure path in
   `store()` returns.
2. **No stuck-detection for the IQC leg → unbounded polling.** `isJobStuck()`
   ([`DigitisationController.php:350`](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L350))
   only covers `ocr_status`/`status` via `isOcrStuck()`/`isHerbascanStuck()` — there is no
   equivalent check against `iqc_status`. `pollIqcStatus()`'s `setInterval` (every 2000ms,
   [`digitisation.tsx:1068`](../../herbarium_digitisation/resources/js/pages/user/digitisation.tsx#L1068))
   has no attempt cap or timeout either. If the `iqc` queue worker is down or the
   dispatched job is lost, the page polls forever showing "Checking quality…" with no
   visible error and no way to tell the user anything is wrong.
3. **Client/Laravel size limits don't guarantee PHP will accept the upload.**
   `SubmitDigitisationJobRequest` allows files up to `max:51200` KB (50MB) each
   ([`SubmitDigitisationJobRequest.php:23`](../../herbarium_digitisation/app/Http/Requests/SubmitDigitisationJobRequest.php#L23)),
   matching the client's own `MAX_FILE_MB` cap
   ([`lib/imageFiles.ts:11`](../../herbarium_digitisation/resources/js/lib/imageFiles.ts#L11)).
   Neither of those is PHP's `upload_max_filesize`/`post_max_size` ini limit, which the
   code's own comment acknowledges separately: "XAMPP caps a request at 20 files / 40 MB"
   ([`digitisation.tsx:1098`](../../herbarium_digitisation/resources/js/pages/user/digitisation.tsx#L1098)).
   The chunking logic (≤10 files, ≤~30MB per request) works around the *request* cap, but
   a single file near the 50MB ceiling can still exceed a stricter `upload_max_filesize`
   than the chunking accounts for — PHP would drop it from `$_FILES` before Laravel's
   validator ever runs, surfacing as a generic "files field is required" 422 rather than
   a size-specific error. Not reproduced live here; inferred directly from the two
   independently-stated, mismatched size budgets in the code.
4. **Phone-link request degrades to a clean error, not a crash.** `GET /api/mobile-scan-link`
   is `auth`-gated; if the session has expired when "Upload from Phone" is clicked, the
   `401` is caught and shown as `t('digitisation.msg.phoneLoginRequired')` in the dialog
   ([`digitisation.tsx:637-643`](../../herbarium_digitisation/resources/js/pages/user/digitisation.tsx#L637)) —
   no silent failure, but also no auto-retry or redirect to login.

## Shared chrome

Same `<AppSidebar />`/`<AppFooter />` as every other page — not re-traced here, see
[`dashboard.md`](dashboard.md).
