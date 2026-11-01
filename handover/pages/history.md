# Page audit: History (`/history`)

Same format as [`dashboard.md`](dashboard.md). This page is the confirmed owner of
`GET /api/identification-dashboard`, which [`identification.md`](identification.md)
found was fetched by *something* but not by the `/identification` page itself — that
loop is now closed. See that file for the identification pipeline's full dataflow
(upload, queueing, WebSocket+poll completion) and the `retry()`/`confirmIdentification()`
endpoints this page also triggers; this doc doesn't re-derive those.

**Scope note**: despite the generic name, this page shows **identification-request
history only** — `IdentificationRequest` rows, filtered to the current user (or
`is_shared`). It does **not** show digitisation-job history (that's a separate page,
`/job`, not covered here).

- **Route**: `Route::inertia('/history', 'user/history')` —
  [`routes/web.php:83`](../../herbarium_digitisation/routes/web.php#L83), `auth`-gated.
  No controller, zero server-side props.
- **Component**: [`resources/js/pages/user/history.tsx`](../../herbarium_digitisation/resources/js/pages/user/history.tsx)
  — 598 lines, everything client-fetched after mount.

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load, and on filter/page change]
  --> fetchDashboard()  [history.tsx:447]
  --> GET /api/identification-dashboard?per_page=9&page={pageRaw}&filter={activeFilter}
  --> PredictionDashboardController::index()  [PredictionDashboardController.php:18]
        |-- $visible = IdentificationRequest::visibleTo($user)   [Postgres]
        |              own jobs, plus is_shared jobs unless User::canViewSharedJobs() is false
        |              (junior_botanist = owner-only; senior_botanist/admin also see shared)
        |-- query 1: counts per category (successful/processing/failed/all), GROUP BY status,
        |            computed over the FULL visible set regardless of the active filter/page
        |            -- always 2 queries per fetch, independent of what's on screen
        |-- query 2: IdentificationRequest::with('predictions')->tap($visible)
        |            ->when($filter, ...)->paginate($perPage)   [Postgres]
        |            -- $appends on the model (image_url, heatmap_url, is_stuck) fire for
        |               EVERY row on EVERY page load, see Failure #1
  --> JSON {data: [...jobs], meta: {current_page, last_page, ...}, counts: {...}}
  --> setJobs(data.data) / setMeta(data.meta) / setCounts(data.counts)
  --> <JobCard> per job -- renders job.image_url, never job.heatmap_url, see Failure #1

[15s poll, only while something on the CURRENT page is still "processing"]
  --> same fetchDashboard()  [history.tsx:469-477]
        -- no WebSocket subscription at all on this page -- contrast with identification.tsx's
           single-item view, which pairs a 15s poll with a Reverb channel; this page is
           polling-only, same as identification.tsx's *batch*-upload items

[User clicks a filter pill (all/successful/processing/failed)]
  --> setActiveFilter(key); setPageRaw(1)  -- resets to page 1, triggers fetchDashboard() via the effect above
        -- counts badge on each pill comes from the SAME response's `counts` object,
           not recomputed client-side

[User clicks "Retry" on a failed/stuck card]
  --> handleRetry(jobId)  [history.tsx:479]
  --> POST /api/identify/{jobId}/retry   -- same endpoint identification.md traces in full
  --> on success: fetchDashboard() again (full re-fetch, not an optimistic local update)
  --> on failure: native alert()  -- same inconsistent-error-UX pattern identification.md
      flagged for this same endpoint on the other page (Failure #6 there)

[User clicks a completed/corrected card]
  --> <Link href={`/identification/${job.id}`}>  -- Inertia nav into the history VIEW of
      /identification, fully traced in identification.md. Processing/failed cards are not
      wrapped in a Link at all (isNavigable check, history.tsx:264-265) -- clicking them does nothing
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Filter pills (All/Successful/Processing/Failed) + counts | Same `/api/identification-dashboard` response's `counts` object | Counts reflect the whole visible set, not just the current page |
| Job card grid | Same response's `data` array | One `<JobCard>` per `IdentificationRequest`; see deep-dive below for what's actually rendered vs. computed-but-unused |
| "Additional matches" expandable row | `job.predictions.slice(1)` | **Dead UI** — see Failure #2, the expand header renders but the list items are commented out |
| Pagination control | Same response's `meta` (`last_page`) | Standard Laravel paginator shape |
| "Retry" button | Visible only when `!job.is_shared && (failed || is_stuck)` | See graph — shared jobs can never show a retry button regardless of status, not explained in a comment |
| Empty/loading banners | Pure client state (`loading`, `hasJobs`) | No fetch of their own |

## Failure cases (verified, not hypothetical)

1. **Every page load signs a `heatmap_url` for every row, even though this page never
   renders it.** `IdentificationRequest::$appends` unconditionally computes both
   `image_url` and `heatmap_url`
   ([`IdentificationRequest.php:35-39,77-87`](../../herbarium_digitisation/app/Models/IdentificationRequest.php#L35))
   on every `toArray()`/`toJson()` — which fires for all 9 (or however many `per_page`
   is) rows `PredictionDashboardController::index()` serializes. `JobCard` only reads
   `job.image_url`
   ([`history.tsx:287-289`](../../herbarium_digitisation/resources/js/pages/user/history.tsx#L287))
   — `job.heatmap_url` is computed (a real SeaweedFS presigned-URL call per row with a
   non-null `heatmap_path`) and discarded every single fetch, including every 15s poll
   tick. Same dead-data shape as the homepage's unused `recent` field
   ([`dashboard.md`](dashboard.md)), but here it costs a live signing call per row
   instead of just unused JSON.
2. **"Additional matches" is half-built.** `additionalPredictions` is computed
   (`job.predictions?.slice(1)`) and used to decide whether to show an expandable
   "Additional Matches" header with a chevron
   ([`history.tsx:334-339`](../../herbarium_digitisation/resources/js/pages/user/history.tsx#L334)),
   but the actual `<MatchItem>` rows that would list those predictions are entirely
   commented out
   ([`history.tsx:340-347`](../../herbarium_digitisation/resources/js/pages/user/history.tsx#L340)).
   Clicking the chevron does nothing — there's no `onClick`/expand-state wired to it
   either. Verified from code; not reproduced live, but the commented-out JSX is
   unambiguous.
3. **Retry failures and network errors both fall back to a native `alert()`.**
   [`history.tsx:490,496`](../../herbarium_digitisation/resources/js/pages/user/history.tsx#L490)
   — same inconsistent-error-UX pattern already flagged for the same endpoint on
   `/identification` itself (see `identification.md` Failure #6).
4. **Counts can include jobs the current filter/page never shows, and vice versa —
   by design, not a bug, but worth stating plainly.** The two queries in `index()`
   are independent: the counts query ignores `$filter` entirely while the list query
   applies it — so a user watching the "Processing" pill's count tick up while on the
   "Failed" filter is seeing real-time truth, just not reflected in the grid below
   until they switch pills. Reasoned from code, consistent with the component's own
   polling comment at [`history.tsx:466-468`](../../herbarium_digitisation/resources/js/pages/user/history.tsx#L466).

## Shared chrome

Same `<AppSidebar />`/`<AppFooter />` as every other page — see
[`dashboard.md`](dashboard.md).
