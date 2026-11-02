# Page audit: Job History (`/job`)

Same format as [`dashboard.md`](dashboard.md). Shares backend with
[`digitisation.md`](digitisation.md)/[`digitisation1.md`](digitisation1.md)
(`DigitisationController`, `/api/digitisation/jobs/*`) but is a **different page with
a different job-listing endpoint** — see the "distinguishing purpose" note below. Also
companion to [`DATAFLOW.md`](../DATAFLOW.md) §1.

**Distinguishing purpose vs. `/digitisation`'s job list**: `digitisation.md` found that
`DigitisationController::index()` builds a paginated `jobs` Inertia prop on every
`/digitisation` page load that `digitisation.tsx` never reads — dead data. **This page
is the actual, fully-featured job-history view** those props were presumably meant to
power: server-side pagination *and* filtering by category (all/pending_review/
successful/processing/failed), live counts independent of the loaded page, WebSocket
push-refresh, a polling fallback, and — uniquely to this page — a modal that lets the
user finish the pending-review (rotate/accept/reject/submit) flow **without leaving
this page and going back to `/digitisation`**.

- **Route**: `Route::inertia('/job', 'user/job')` —
  [`routes/web.php:53`](../../herbarium_digitisation/routes/web.php#L53), inside the
  same plain `auth` group as `/digitisation1` (opens
  [`routes/web.php:34`](../../herbarium_digitisation/routes/web.php#L34)). No
  controller, zero server props.
- **Component**: [`resources/js/pages/user/job.tsx`](../../herbarium_digitisation/resources/js/pages/user/job.tsx)
  — 1200 lines. Renders `PendingReviewCard` or `JobCard` per job depending on category,
  plus a `ReviewModal` that reuses the same rotate/override/submit mechanics
  `digitisation.md` already traced on the upload page itself.

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load / filter pill clicked / pagination changed]
  --> GET /api/digitisation/jobs?per_page=9&page={n}&filter={key}  [jobsUrlFor(), job.tsx:119]
  --> DigitisationController::jobsSummary()  [DigitisationController.php:94]
        -- scoped to `$visible`: excludes any job still sitting at the raw upload/
           pending-IQC stage (ocr_progress_step null AND ocr_status in [null,'pending']
           AND progress_step not like '%submitted%' AND iqc_status=='pending') --
           i.e. a job only appears here once IQC has actually produced an outcome
  --> counts: ExtractJob::groupBy(JOB_CATEGORY_SQL)  [Postgres] -- independent of page/filter,
         so pills stay correct even for jobs not on the loaded page
  --> jobs: ExtractJob::with('images', 'segmentation_unreviewed_count')
         ->whereRaw(JOB_CATEGORY_SQL = ?filter)->paginate()  [Postgres]
        -- per row: preview_url via Storage::disk('s3')->temporaryUrl(thumbnail_path,+15min)
           [SeaweedFS, presigned], falling back to the imagePreview route if no thumbnail yet
        -- per row: pending_review flag computed by its OWN inline boolean
           [DigitisationController.php:162-164], NOT reused from JOB_CATEGORY_SQL even
           though the filter/count query right above it in the same method uses that
           SQL CASE -- see Failure #1
  --> JSON {data: JobSummaryItem[], meta, counts}
  --> setJobsByKey(cacheKey, data) + setServerCounts(counts)
  --> each item rendered as PendingReviewCard (if item.pending_review) or JobCard,
         chosen by client-side getJobCategory()  [job.tsx:138] -- the class-level
         comment on JOB_CATEGORY_SQL itself says this function is meant to be its
         "SQL twin, keep in sync" [DigitisationController.php:34]

[Polling fallback -- runs continuously regardless of WebSocket availability] [job.tsx:973-1012]
  --> same GET jobsUrl, every 4s (POLL_INTERVAL_MS), but only RESCHEDULED if the
         response shows any active/pending work anywhere (not just the visible page) --
         stops cleanly once everything is terminal

[WebSocket push -- Echo/Reverb private channel `digitisation.user.{userId}`] [job.tsx:955-970]
  --> listens for `DigitisationJobStatusUpdated`
  --> on event: re-fetches the SAME jobsUrl via plain HTTP (the socket event carries no
         payload of its own, it's just a "go refetch" signal) -- so this is a push-
         triggered refetch, not a push-delivered payload

[Prefetch of adjacent pages/filters] [job.tsx:1016-1037]
  --> fetch(jobsUrlFor(otherFilter, itsCurrentPage)) for every filter with count > 0,
         plus this filter's next page -- cached in jobsByKey, never shown as loading

[Pending-review card -- "Review & Start" opens ReviewModal]
  --> GET /api/digitisation/jobs/{jobId}/status  -- SAME endpoint digitisation.md's
         upload-page IQC poll uses [DigitisationController::status(), line 283];
         this modal polls it independently every 4s while open [job.tsx:493-497]
  --> rotate button --> PATCH .../images/{imageId}/correction {rotation}
  --> accept/reject button --> PATCH .../images/{imageId}/correction {override_decision}
        -- both identical to the mechanics digitisation.md already traced; this modal
           is a second, independent UI for the exact same action
  --> "Start" --> POST /api/digitisation/jobs/{jobId}/submit {run_name}
        -- same submitAcceptedBatch() digitisation.md's deep-dive covers
  --> router.visit('/digitisation1?job_id=...')  -- same hand-off as digitisation.tsx's own

[JobCard -- "View details" on the OCR/HerbaScan progress bars]
  --> pure navigation, no fetch: `/digitisation/review?job_id=...` (not yet submitted)
         or `/digitisation1?job_id=...#plant-digitisation|persisted-outputs` (submitted) --
         [buildDetailsHref(), job.tsx:798-803] -- the hash anchor just scrolls to a
         section id already present on the digitisation1 page, it carries no extra data

[JobCard -- segmentation-review banner, when segmentation_unreviewed_count > 0]
  --> router.visit(item.segmentation_review_url)  -- url is pre-built server-side and
         already null unless the job isViewableBy() the current user (same gate
         digitisation1.md found on its own copy of this banner)

[JobCard -- "Retry" (shown when failed or stuck)]
  --> POST /api/digitisation/jobs/{jobId}/retry  --> DigitisationController::retryFailedJob()
         [DigitisationController.php:425] -- 422 unless ocr_status=='failed'/stuck or
         herbascan status=='failed'/stuck; clears only the side(s) that actually failed
  --> router.visit('/digitisation1?job_id=...')

[PendingReviewCard -- "Remove Job"]
  --> window.confirm() --> DELETE /api/digitisation/jobs/{jobId}
  --> DigitisationController::destroyPendingReview()  [DigitisationController.php:380]
        -- 422 "Only jobs pending review can be removed" if iqc_status != completed or
           already submitted; otherwise hard-deletes the ExtractJob row AND its S3
           thumbnail/corrected files + local stored_path file, best-effort (logged, not
           thrown, on cleanup failure)
  --> optimistic client-side removal from every cached filter/page + local count decrement
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Filter pills + counts | `GET /api/digitisation/jobs` `counts` field | Independent of the loaded page — a pill's number reflects every job in that category app-wide, not just what's fetched |
| Job grid (pending-review / standard cards) | Same endpoint's `data` array, paginated server-side | See dataflow graph — split into two card components by `getJobCategory()` |
| "Review & Start" modal | `GET /api/digitisation/jobs/{id}/status`, polled every 4s while open | Duplicates the rotate/accept-reject/submit UI `digitisation.md` already documented on the upload page itself |
| OCR/HerbaScan progress bars + "View details" links | Same job-list payload (`ocr_progress_step`/`herbascan_progress_step` → `serviceProgressPercent()`) | Pure navigation, no extra fetch on click |
| Segmentation-unreviewed banner | Same payload (`segmentation_unreviewed_count`/`segmentation_review_url`) | `url` pre-gated server-side to any signed-in user, not owner/admin — `isViewableBy()` is just `$user !== null` (see [`segmentation-review.md`](segmentation-review.md)'s deep-dive); editing on that page is what's actually owner/admin-gated |
| "Retry" / "Remove Job" buttons | `POST .../retry` / `DELETE /api/digitisation/jobs/{id}` | See dataflow graph |
| Pagination control | Client-computed from `serverCounts`/`PAGE_SIZE` (9) | No separate fetch — reuses whatever page was already loaded/prefetched |

## Failure cases (verified, not hypothetical)

1. **The per-row `pending_review` flag and the `JOB_CATEGORY_SQL` used for
   filtering/counting in the very same request are two independently-written
   conditions, not one shared expression.** `jobsSummary()` filters/counts jobs using
   `self::JOB_CATEGORY_SQL` ([`DigitisationController.php:36-42`](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L36),
   used at [lines 119](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L119)
   and [139](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L139))
   but computes each row's own `pending_review` boolean with a hand-written,
   differently-structured condition
   ([lines 162-164](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L162)).
   They currently agree in practice, but nothing enforces that — a future edit to one
   without the other could make a job's filter-pill bucket disagree with which card
   component (`PendingReviewCard` vs `JobCard`) actually renders for it. Reasoned from
   code, not reproduced live.
> **Update (role split):** this gap now applies only to roles that can view shared work. For `junior_botanist` (`User::canViewSharedJobs()` is false), the job lists, counts and every per-job endpoint (`status`, `submit`, `retry`, delete, previews, OCR results, outputs, image edits) use `ExtractJob::scopeVisibleTo()`, and `DigitisationResultController` (result download, JSON preview, import) uses `isViewableBy()`, so another user's job returns 404. Senior botanists and admins are unchanged.

2. **No ownership check on any endpoint this page calls — same gap `digitisation1.md`
   found, reachable from a second page.** `jobsSummary()`, `status()`,
   `retryFailedJob()`, and `destroyPendingReview()` all look jobs up by
   `external_job_id` alone, with no `user_id`/owner filter
   (confirmed in each method body read for this audit; the enclosing route group's own
   comment already documented in `digitisation1.md`'s metadata applies identically
   here). **Confirmed, not just suspected**: `jobsSummary()`'s full body
   ([lines 94-170](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L94))
   has no `user_id`/owner filter anywhere — `ExtractJob::query()` and the `$counts`
   query both run unscoped except for the `$visible` status filter. This is worse
   than `/digitisation1`'s per-job IDOR: it means every signed-in user's `/job` page
   and `GET /api/digitisation/jobs` response **lists every other user's jobs by
   default**, with no guessing required — this is the page people land on first, not
   an edge case reached only by a guessed ID.
3. **A WebSocket-triggered refresh and the polling fallback can race.** Both the Echo
   listener and the `setTimeout` poll call the identical `fetch(jobsUrl)` independently
   ([job.tsx:959](../../herbarium_digitisation/resources/js/pages/user/job.tsx#L959) and
   [job.tsx:979](../../herbarium_digitisation/resources/js/pages/user/job.tsx#L979)) —
   if a `DigitisationJobStatusUpdated` broadcast lands moments before a scheduled poll
   tick, two near-simultaneous requests for the same page/filter fire; harmless
   (idempotent GETs, last one to resolve wins the state update) but wasted traffic.
   Reasoned from code, not reproduced live.
4. **`destroyPendingReview()`'s file cleanup is best-effort and silent on failure.**
   S3/local-disk deletion failures are caught and only `Log::warning`'d
   ([lines 409-414](../../herbarium_digitisation/app/Http/Controllers/DigitisationController.php#L409))
   — the DB row is already gone by that point regardless, so a user who removes a
   pending-review job always sees success, even if orphaned files are left on
   SeaweedFS/local disk. Reasoned from code, not reproduced live.

## Shared chrome

Same `<AppSidebar />`/`<AppFooter />` as every other page — not re-traced here, see
[`dashboard.md`](dashboard.md).
