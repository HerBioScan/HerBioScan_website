# Page audit: Review Job (`/digitisation/review`)

Same format as [`dashboard.md`](dashboard.md). A **third** lightweight skin on the
exact same IQC-review/submit mechanics already traced in
[`digitisation.md`](digitisation.md) (the upload page's own in-place review UI) and
[`job.md`](job.md) (the "Review & Start" modal) — see the deep-dive below for how
this one differs. The only page that links here is `/job`'s own `JobCard` "View
details" button, specifically for a job that **hasn't been submitted yet**
([`job.tsx:802`](../../herbarium_digitisation/resources/js/pages/user/job.tsx#L802),
already documented in `job.md`'s dataflow graph). `/digitisation.tsx` does **not**
link here at all (grepped, no match) — this page is reachable only from `/job`.

- **Route**: `Route::inertia('/digitisation/review', 'user/job-review')->name('digitisation.review')` —
  [`routes/web.php:47`](../../herbarium_digitisation/routes/web.php#L47), the same
  plain `auth` group as `/job`/`/digitisation1`
  (opens [`routes/web.php:34`](../../herbarium_digitisation/routes/web.php#L34)). No
  controller, zero server props — confirmed from the bare `Route::inertia` call.
- **Component**: [`resources/js/pages/user/job-review.tsx`](../../herbarium_digitisation/resources/js/pages/user/job-review.tsx)
  — only 266 lines, by far the smallest of the job-review UIs. `job_id` comes from
  the URL's `?job_id=` query param, read directly via `URLSearchParams`
  ([line 91](../../herbarium_digitisation/resources/js/pages/user/job-review.tsx#L91)) —
  not an Inertia prop.
- **Backend hit**: entirely `DigitisationController` (same controller as every other
  job page) — `status()`
  ([`DigitisationController.php:283`](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L283)),
  `saveImageCorrection()`, `submitAcceptedBatch()`, `imagePreview()`. No new backend
  code was written for this page — it's a pure frontend variant.

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load / every 4s poll, unconditionally, for as long as the tab stays open]
  --> GET /api/digitisation/jobs/{jobId}/status
  --> DigitisationController::status()  [line 283]
        -- looked up by `external_job_id` ALONE, no `user_id`/owner filter
           (confirmed by re-reading the method body here -- same unscoped
           lookup job.md's Failure #2 already found on this exact endpoint)
        -- pipeline_settings computed fresh from PipelineSetting::*Enabled()
           [Postgres, pipeline_settings] on every single poll tick
  --> JSON {job_id, iqc_status, cc_status, pipeline_settings, images[]}
  --> setData(json)  -- no stop condition: unlike job.tsx's polling fallback
         (which reschedules only while something is still active) or
         digitisation1.md's 10-min stall detector, THIS interval keeps firing
         every 4s indefinitely until the component unmounts -- see Failure #1

[Per-image thumbnail]
  --> <img src="/api/digitisation/jobs/{jobId}/images/{imageId}/preview">
         -- same imagePreview() endpoint every other job page uses, loaded as a
            plain <img> tag (not a fetched+cached blob url like digitisation1.md's
            version) -- browser handles caching/concurrency itself

[Image card -- "Force accept" (shown only when !accepted_for_submission)]
  --> PATCH /api/digitisation/jobs/{jobId}/images/{imageId}/correction
         {override_decision: "accept"}
  --> DigitisationController::saveImageCorrection()  -- identical endpoint
         digitisation.md/job.md already traced; response is NOT checked for
         res.ok here -- see Failure #2
  --> fetchStatus()  -- re-polls immediately to refresh the grid

["Submit N accepted images for processing" button]
  --> disabled unless iqc_status === 'completed' AND acceptedCount > 0
  --> POST /api/digitisation/jobs/{jobId}/submit
  --> DigitisationController::submitAcceptedBatch()  -- same boundary
         digitisation.md's deep-dive already covers
  --> router.visit('/digitisation1?job_id=...')  -- same hand-off every other
         page uses once a job is actually submitted
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| "Quality check status" badge + disabled-pipeline notes | `GET .../status` response (`iqc_status`, `pipeline_settings`) | Polled every 4s unconditionally — see Failure #1 |
| Image grid (thumbnail, IQC/CC labels, reasons, Force accept) | Same `status` payload's `images[]` array | `iqcLabel()`/`ccLabel()` ([lines 44-62](../../herbarium_digitisation/resources/js/pages/user/job-review.tsx#L44)) are pure client-side string formatting, no extra fetch |
| "Force accept" button | `PATCH .../correction` | Fire-and-forget — see Failure #2 |
| Submit button + accepted count | Client-computed `acceptedCount` from the same `images[]` array | No separate count fetch |
| "No job specified" fallback | `jobId` being `null` from the URL | Pure client guard, no fetch attempted at all in that case |

## Failure cases (verified, not hypothetical)

1. **Polling never stops, even once the job is fully submitted or terminal.**
   `useEffect`'s `setInterval` ([`job-review.tsx:110-113`](../../herbarium_digitisation/resources/js/pages/user/job-review.tsx#L110))
   has no status-based exit condition — unlike `job.md`'s polling fallback (which
   only reschedules while something is still active) or `digitisation1.md`'s 10-min
   stall detector. The only thing that stops it is the component unmounting
   (navigating away). A user who submits the job and then stays on a stale copy of
   this page (e.g. back-button) keeps polling every 4s forever. Reasoned from code,
   not reproduced live.
2. **"Force accept" never checks the response.** `forceAccept()`
   ([lines 117-132](../../herbarium_digitisation/resources/js/pages/user/job-review.tsx#L117))
   doesn't inspect `res.ok` or catch a network error — a failed override silently
   leaves the image in its prior (rejected) state with no error shown to the user,
   who just sees the "Force accept" button still present after the next poll tick
   with no explanation. Reasoned from code, not reproduced live.
3. **Same unscoped-lookup gap as every other job endpoint.** `status()` looks the
   job up by `external_job_id` alone with no `user_id` filter
   ([`DigitisationController.php:285-287`](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L285)),
   already documented as a real IDOR in `job.md`'s Failure #2 and
   `digitisation1.md` — this page reaches the identical endpoint, so any
   authenticated user who can guess/obtain another user's `job_id` can view and
   "Force accept"/submit their in-progress job from this page too. Confirmed by
   re-reading the method body for this audit, not reproduced live over HTTP.
4. **`handleSubmit`'s error path leaves the page stuck if `submitting` was never
   reset on success.** On success the code calls `router.visit()` without resetting
   `submitting` back to `false` ([lines 153-155](../../herbarium_digitisation/resources/js/pages/user/job-review.tsx#L153)) —
   harmless in practice since the Inertia navigation unmounts the component
   immediately afterward, but worth noting it relies on that navigation actually
   completing; if `router.visit` were ever interrupted, the button would stay
   disabled with no recovery. Reasoned from code, not reproduced live.

## Shared chrome

Same `<AppSidebar />` as every other page — notably this page has **no
`<AppFooter />`** at all (not present anywhere in the component, confirmed by
reading the whole file), unlike every other page in this series. Not re-traced
further here, see [`dashboard.md`](dashboard.md).
