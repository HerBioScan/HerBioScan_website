# Page audit: Segmentation Review (`/digitisation/jobs/{externalJobId}/segmentation`)

Same format as [`dashboard.md`](dashboard.md). Companion to
[`job.md`](job.md) and [`digitisation1.md`](digitisation1.md), both of which link to
this page via a "segmentation-unreviewed" banner on a job card — this file is that
banner's destination, documented for the first time. Also distinct from
[`job-review.md`](job-review.md): that page is the pre-submission **IQC** (image
quality) review; this one is post-OCR/HerbaScan **segmentation** review — what
HerbaScan detected on each sheet (leaf outlines, measurements), reachable only after
a job has components imported.

- **Route**: `Route::get('/digitisation/jobs/{externalJobId}/segmentation', [SegmentationReviewController::class, 'page'])->name('segmentation.review')` —
  [`routes/web.php:58-59`](../../herbarium_digitisation/routes/web.php#L58), inside the
  same plain `auth` group as `/job`/`/digitisation1`
  (opens [`routes/web.php:34`](../../herbarium_digitisation/routes/web.php#L34)). The
  route block's own comment
  ([`routes/web.php:55-57`](../../herbarium_digitisation/routes/web.php#L55)) states:
  "Any signed-in user can read; the edit routes below return 403 unless the user owns
  the job or is an admin" — verified below, and it holds up.
- **Component**: [`resources/js/pages/user/segmentation-review.tsx`](../../herbarium_digitisation/resources/js/pages/user/segmentation-review.tsx)
  — **4,179 lines, the largest component in the app** (a canvas-based polygon/box
  editor). Receives `jobId`, `jobName`, `canEdit`, `initialSheets`, `initialSheet` as
  Inertia props ([lines 112-115](../../herbarium_digitisation/resources/js/pages/user/segmentation-review.tsx#L112)) —
  the first sheet's full detail rides along with the initial page load so the editor
  can start rendering without a second round-trip, then every subsequent sheet switch
  is a plain client fetch.
- **Controllers**: read-only —
  [`app/Http/Controllers/SegmentationReviewController.php`](../../herbarium_digitisation/app/Http/Controllers/SegmentationReviewController.php)
  (321 lines); edits — a **separate**
  [`app/Http/Controllers/SegmentationEditController.php`](../../herbarium_digitisation/app/Http/Controllers/SegmentationEditController.php)
  (308 lines), backed by `SegmentationEditService`/`SegmentationResegmentService`.

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load]
  --> GET /digitisation/jobs/{jobId}/segmentation
  --> SegmentationReviewController::page()  [line 36]
        -- accessibleJob(): ExtractJob::where('external_job_id', ...)->first(),
           then isViewableBy($user) -- true for ANY signed-in user, not owner-gated
           [ExtractJob.php:149-152]  [Postgres]
        -- sheetsPayload(): every sheet with components_imported_at set, sorted so the
           sheet needing most attention (most `attention` flags, then lowest min
           segmentation_score) comes first  [line 71-104]
        -- sheetPayload() for that first sheet only, bundled in the same response
  --> Inertia props {jobId, jobName, canEdit, initialSheets, initialSheet}
        -- canEdit = job.isEditableBy($user): true only if $user owns the job
           (user_id match) or $user->role === 'admin'  [ExtractJob.php:158-166]
  --> <AppSidebar /> + editor UI, sheet list sorted worst-first

[Sheet list refetch -- only when sheets.job_id !== jobId, i.e. basically never after
 mount unless the initial prop was for a different job] [segmentation-review.tsx:917-937]
  --> GET /api/segmentation-review/{jobId}  [sheets(), SegmentationReviewController.php:56]
  --> same sheetsPayload()/accessibleJob() as page load  [Postgres]
  --> setSheets(json)

[Sheet selected (sidebar click)] [segmentation-review.tsx:943-962]
  --> GET /api/segmentation-review/{jobId}/images/{imageId}  [sheet(), line 107]
  --> sheetPayload(): components with polygon/bbox/measurements + dropped detections
        that never became a mask  [Postgres, ExtractJobComponent]
  --> setDetail(json) -- canvas re-renders with the new sheet's polygons/boxes

[Polling -- ONLY while some sheet in the list is 'resegmenting'] [segmentation-review.tsx:966-984]
  --> every 5s: GET .../segmentation-review/{jobId} (list) + .../images/{selectedId}
         (detail, if one is open) -- stops cleanly the moment nothing is resegmenting
         (contrast with job-review.md's Failure #1, whose poll never stops itself)

[Image load -- frame-size probe] [segmentation-review.tsx:997-1009]
  --> <img> loaded from image_url (= GET /api/segmentation-review/{jobId}/images/{imageId}/image,
         [image(), line 240] -- the ORIGINAL upload file, served from local disk or
         `Storage::disk('public')` [SeaweedFS-backed via UploadStorageService], not a
         presigned S3 URL like most other pages -- same-origin <img src> instead)
  --> browser's decoded naturalWidth/naturalHeight compared against analysis_width/
         analysis_height the backend recorded -- a mismatch suppresses the polygon
         overlay entirely rather than draw it in the wrong place (deliberate, commented
         in code as safer than a silently-misaligned overlay)

[Editor actions -- "accept" / "reopen" / delete component / restore component /
 save polygon / set|reset scale -- all via the shared send() helper] [segmentation-review.tsx:1362-1400]
  --> fetch(`/api/segmentation-review/{jobId}/images/{imageId}/{path}`, {method, body})
        -- X-XSRF-TOKEN header read from cookie, not Inertia's own CSRF handling
  --> SegmentationEditController::{accept,reopen,deleteComponent,restoreComponent,
         savePolygon,setScale,resetScale}()
        -- EVERY one of these (and stageBoxes) routes through the private editable()
           guard first [SegmentationEditController.php:185-204]:
             404 if job not found, 403 unless job.isEditableBy($user) [line 189],
             404 if the sheet has no review data, 409 if it's mid-resegmentation
        -- mutates ExtractJobComponent/ExtractJobImage rows  [Postgres]
        -- delete()/restore() also queue SyncComponentCropsJob (not traced further)
  --> response is the SAME sheetPayload() shape the page-load/sheet-select calls use
        -- applyDetail(data) replaces local state AND patches that one sheet's summary
           in the already-loaded list, so counts/flags update without a full refetch

[Resegment flow -- "stage" boxes, then send the batch]
  --> PUT .../images/{imageId}/boxes {boxes: [...]}
  --> SegmentationEditController::stageBoxes() -- validBoxes() clamps/validates each
         box to the analysed frame, rejects boxes <8px/side or referencing an unknown/
         deleted component_id [lines 244-291]
  --> SegmentationResegmentService::stage(): diffs against existing boxes (a box
         identical to what's already there is dropped, not re-staged), sets
         review_status='needs_resegment', clears any stale resegment_request_id
  --> ["Re-segment" button] --> POST /api/segmentation-review/{jobId}/resegment
         {image_ids?: [...]}  -- NOT routed through editable() (no single imageId),
         but has its OWN identical abort_unless(isEditableBy) check inline
         [SegmentationEditController.php:143] -- same guard, different call site
  --> gathers every sheet still 'needs_resegment' with staged boxes that isn't
         already mid-resegment, 422s if none/too many (>50)/duplicate filenames
  --> SegmentationResegmentService::request(): sets review_status='resegmenting' +
         a shared request_id per sheet, dispatches SubmitResegmentJob (async, calls
         out to HerbaScan) [queue, not traced further]
  --> 202 {request_id, sheets: [...]}  -- the page doesn't block on the result; the
         5s poll above is what eventually picks up the completed/failed state
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Sheet list (sidebar) | Inertia prop on load, `GET /api/segmentation-review/{jobId}` thereafter | Sorted worst-first server-side; `can_edit`/`low_score_threshold`/`plant_classes` ride along in the same payload |
| Selected sheet's canvas (image + polygons/boxes) | `GET .../images/{imageId}` | First sheet bundled with page load; every other selection is a fresh fetch |
| "Needs attention" flags (no components / dropped detections / low score) | Computed server-side in `summary()` ([lines 274-315](../../herbarium_digitisation/app/Http/Controllers/SegmentationReviewController.php#L274)), not re-derived client-side | `LOW_SCORE_THRESHOLD = 0.93`, chosen because it flags ~11% of leaves per the code's own comment |
| Accept / Reopen / Delete / Restore / Save polygon / Set-reset scale buttons | `send()` → one of `SegmentationEditController`'s 8 image/component-scoped endpoints | All gated identically — see ownership deep-dive below |
| "Re-segment" button + staged-box editor | `PUT .../boxes` then `POST .../resegment` | See dataflow graph; resolved asynchronously via polling, not the POST's own response |
| Deleted-components panel + "Restore" | Same sheet payload's `components` array, filtered client-side to `status === 'deleted'` | Deletion has no confirm dialog, but is reversible in-place via this panel — see Failure #3 |
| Measurements CSV download | `GET /api/digitisation/jobs/{jobId}/measurements.csv` (not called from this component — linked elsewhere) | See deep-dive below |
| Original-image frame-mismatch warning | Client-side `<img>` decode vs. `analysis_width`/`analysis_height` props | Pure client computation, no extra fetch |

## Deep-dive: the ownership model actually holds up — and corrects an earlier doc

This is the first page in the whole series where the route group's own "owner/admin
only" claim is **accurate for every edit action**, not just an aspiration:

- **Every one of `SegmentationEditController`'s 9 mutating endpoints** — `accept`,
  `reopen`, `deleteComponent`, `restoreComponent`, `savePolygon`, `setScale`,
  `resetScale`, `stageBoxes` (all via the shared `editable()` guard,
  [lines 185-204](../../herbarium_digitisation/app/Http/Controllers/SegmentationEditController.php#L185))
  and `resegment` (its own identical inline check,
  [line 143](../../herbarium_digitisation/app/Http/Controllers/SegmentationEditController.php#L143))
  — calls `abort_unless($job->isEditableBy($request->user()), 403, ...)` before doing
  anything. `isEditableBy()` ([`ExtractJob.php:158-166`](../../herbarium_digitisation/app/Models/ExtractJob.php#L158))
  is a real owner-or-admin check: `$this->user_id === $user->user_id || $user->role === 'admin'`.
  Verified by reading every method body, not sampled — this is the one consistent
  guard found anywhere in the digitisation pipeline so far.
- `editable()` also scopes every lookup **through the job**: a sheet not on this job,
  or a component not on that sheet, is a 404, not a cross-job leak
  ([lines 191-201](../../herbarium_digitisation/app/Http/Controllers/SegmentationEditController.php#L191)).
- Read access (`page()`, `sheets()`, `sheet()`, `image()`, `measurementsCsv()`) uses a
  **different, deliberately looser** check: `accessibleJob()`
  ([lines 264-268](../../herbarium_digitisation/app/Http/Controllers/SegmentationReviewController.php#L264))
  calls `isViewableBy($user)`, which is just `$user !== null`
  ([`ExtractJob.php:149-152`](../../herbarium_digitisation/app/Models/ExtractJob.php#L149)) —
  **any** signed-in user, not just the owner/admin. This matches the route comment's
  "any signed-in user can read" and is the correct, intentional two-tier design (read
  widely, write narrowly) — not a bug.

**Correction to `job.md`/`digitisation1.md`**: both files describe the segmentation
banner's `segmentation_review_url` as "pre-built server-side and already null unless
the job `isViewableBy()` the current user" and gloss that as "pre-gated server-side to
owner/admin only." Tracing `segmentationReviewUrl()`
([`DigitisationController.php:724-729`](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L724))
confirms it does call `isViewableBy()` — but as shown above, `isViewableBy()` is **not**
an owner/admin check, it's "any signed-in user." So the *link* is visible to anyone
signed in (consistent with this page's own read-access policy), and it's only the
*editing* on this page that's actually owner/admin-gated. The two earlier docs'
framing overstates what the link's own gate does, even though their practical
conclusion (random users can't edit someone else's segmentation) is still correct —
just enforced one layer further in than they said.

## Deep-dive: `measurementsCsv()` export

`GET /api/digitisation/jobs/{externalJobId}/measurements.csv` →
`SegmentationReviewController::measurementsCsv()`
([lines 198-228](../../herbarium_digitisation/app/Http/Controllers/SegmentationReviewController.php#L198)).
Streamed (`response()->streamDownload`), not buffered, so it scales fine with sheet
count. Pulls from `PlantMeasurement` (the review-adjusted numbers), not the static file
HerbaScan originally wrote (`digitisation.results.download`), and tags every row with
a `review_status` (`unreviewed`/`confirmed`/`edited`) joined in from
`ExtractJobComponent.status` by `leaf_name`. Also defuses CSV-formula injection:
any cell starting with `=`, `+`, `-`, or `@` gets a leading `'` prepended
([`csvCell()`, lines 231-234](../../herbarium_digitisation/app/Http/Controllers/SegmentationReviewController.php#L231)) —
a deliberate, correctly-applied mitigation, not something found broken. Not called
from inside `segmentation-review.tsx` itself (grepped, no match) — it's linked from
elsewhere in the digitisation flow, out of scope for this file.

## Failure cases (verified, not hypothetical)

1. **No confirm dialog on component deletion, but it's reversible in-page.** The
   "Delete" action on a selected component fires `DELETE .../components/{id}`
   immediately on click, with no `window.confirm()` or modal
   ([lines 3500-3520](../../herbarium_digitisation/resources/js/pages/user/segmentation-review.tsx#L3500) —
   grepped the whole file for `confirm(`, zero matches). This is mitigated by the
   deleted-components panel rendering a "Restore" button for exactly this component
   right away ([lines 3885-3942](../../herbarium_digitisation/resources/js/pages/user/segmentation-review.tsx#L3885)),
   so a misclick is a one-click undo, not data loss — noted as a real but low-severity
   gap, not an outright bug. Reasoned from code, not reproduced live.
2. **`resegment()`'s 409/validation ordering can surprise a multi-sheet batch.** If
   any of the requested sheets is already `resegmenting`, it's silently filtered out
   of `$waiting` ([line 158](../../herbarium_digitisation/app/Http/Controllers/SegmentationEditController.php#L158))
   rather than erroring — so a user who clicks "re-segment all" while one sheet from a
   previous batch is still in flight gets a 202 covering fewer sheets than they asked
   for, with no per-sheet feedback about which ones were skipped and why. Reasoned
   from code, not reproduced live.
3. **A lost re-segmentation request silently resolves to an error state only on next
   poll/visit, with no server-side timeout.** `summary()`'s `$lost` check
   ([lines 288-289](../../herbarium_digitisation/app/Http/Controllers/SegmentationReviewController.php#L288))
   infers a stuck `resegmenting` sheet from `review_status === 'resegmenting' && !
   isResegmenting()` — but `isResegmenting()`'s own staleness window isn't defined in
   either controller read for this audit (likely a time-since-`resegment_requested_at`
   check on the model). Until whatever that threshold is elapses, a genuinely-hung
   HerbaScan callback shows as still running with no user-facing indication anything
   is wrong. Reasoned from code (the model method itself wasn't opened), not
   reproduced live.
4. **The frame-mismatch probe can leave a sheet with no visible overlay and no
   explanation of why.** If the browser's decoded image dimensions don't match
   `analysis_width`/`analysis_height`, the polygon overlay is suppressed entirely
   ([lines 997-1009](../../herbarium_digitisation/resources/js/pages/user/segmentation-review.tsx#L997)) —
   a deliberate safety choice (drawing misaligned outlines would be worse), but the
   component wasn't checked for whether a user-facing message explains *why* the
   canvas looks empty beyond the raw `probe.result === 'mismatch'` state. Reasoned
   from code, not reproduced live.

## Shared chrome

Renders `<AppSidebar />` ([line 2147](../../herbarium_digitisation/resources/js/pages/user/segmentation-review.tsx#L2147)),
confirmed by reading the whole file — but **no `<AppFooter />` anywhere** (same gap
`job-review.md` found on its page), consistent with this being a full-screen editor
that wants the vertical space. Not re-traced further, see [`dashboard.md`](dashboard.md).
