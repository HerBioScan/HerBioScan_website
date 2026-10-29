# Page audit: Homepage (`/`)

First of a per-page series — one deep-dive per page: where each piece of UI gets its
data, which function retrieves it, where files are stored, and concrete failure cases.
Companion to [`DATAFLOW.md`](../DATAFLOW.md) (cross-page flows) and
[`MODULE_ARCHITECTURE/`](../MODULE_ARCHITECTURE/README.md) (module responsibilities) —
this is the per-page layer those two don't cover.

- **Route**: `Route::inertia('/', 'user/dashboard')->name('dashboard')` —
  [`routes/web.php:46`](../../herbarium_digitisation/routes/web.php#L46), inside the
  `auth` middleware group (first one, opens ~line 33). **No controller** — Inertia
  renders the page with zero server-side props; everything client-visible is either
  static (translations, nav links) or fetched client-side after mount.
- **Component**: [`resources/js/pages/user/dashboard.tsx`](../../herbarium_digitisation/resources/js/pages/user/dashboard.tsx)

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Gallery carousel, on mount]
  --> GET /home-data
  --> StatsController::getDashboardData()
  --> HerbariumSheets::whereNotNull('sheet_thumbnail_path')->skip($offset)->limit(5)->get()  [Postgres]
        -- $offset = max(0, rand(0, count-5))  <- throws if count < 5, see Failure #1
  --> map each row to {id, name, image_path}
        -- image_path = Storage::disk('s3')->temporaryUrl(sheet_thumbnail_path, +15min)   [SeaweedFS, presigned]
  --> JSON {gallery: [...], recent: [...]}   <- `recent` built but unused by this page, see below
  --> setGalleryImages(response.data.gallery)
  --> <GalleryImage> tags, <img src={presigned url}>
```

## Section-by-section data sources

| Section                                                       | Source                                                        | Notes                                                                                                                                                                                             |
| ------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hero ("Welcome, {name}")                                      | `usePage().props.auth.user.name` (Inertia shared prop)      | No fetch — comes free with every Inertia response. Falls back to `t('common.guest')` if `auth.user` is null (shouldn't happen given the route is auth-gated, but the fallback exists anyway) |
| Pipeline step cards (Identify/Digitise/Catalog/Explore/Stats) | Hardcoded `pipelineSteps` array in the component (line 642) | Pure navigation — static copy + `href`s, no backend call                                                                                                                                       |
| Workflow diagram image                                        | Static asset `/SystemWorkflow.png` (public dir)             | Not from the database                                                                                                                                                                             |
| **Specimen gallery carousel**                           | `GET /home-data` → `StatsController::getDashboardData()` | The only real data dependency on this page — see below                                                                                                                                           |
| About / metadata panel, footer, credits                       | Hardcoded in the component / i18n strings                     | Static                                                                                                                                                                                            |

## The one real fetch: `GET /home-data`

- Route: [`routes/web.php:221`](../../herbarium_digitisation/routes/web.php#L221) — also
  behind `auth` (second auth group). An unauthenticated request to `/` redirects to the
  named `login` route (`Route::inertia('/login', 'auth/login')`, line 304) before this
  is ever called, so the endpoint itself is unreachable by guests.
- Handler: [`StatsController::getDashboardData()`](../../herbarium_digitisation/app/Http/Controllers/StatsController.php#L145)
- Query: picks **5 random rows** from `herbarium_sheets` where `sheet_thumbnail_path`
  is not null, using an `OFFSET`-based random pick (`rand(0, count-5)` then `skip()->limit(5)`)
  instead of `inRandomOrder()` (`ORDER BY RAND()`) — a deliberate perf fix, O(1) vs
  scoring every row.
- Image storage: `sheet_thumbnail_path` is a key on **SeaweedFS (S3-compatible)**, not
  local disk — resolved via `Storage::disk('s3')->temporaryUrl($path, now()->addMinutes(15))`,
  a **presigned URL valid 15 minutes**. The frontend `<img>` tag points straight at that
  presigned URL, not at a Laravel route.
- The controller also builds a `recent` array (5 most-recently-updated sheets) in the
  same response — **`dashboard.tsx` never reads `response.data.recent`**, only
  `.gallery` (line 723). Either dead code or an unfinished "Recent Species Added"
  section that was never wired up on this page.

## Failure cases (verified, not hypothetical)

1. **Fewer than 5 `herbarium_sheets` rows have a thumbnail → 500 error.**
   `rand(0, $count - 5)` — if `$count < 5`, the second argument goes negative. PHP 8's
   `rand()` throws `ValueError: rand(): Argument #1 ($min) must be less than or equal to argument #2 ($max)` when min > max, uncaught here. This is a real failure mode on
   a near-empty dataset (e.g. a fresh dev seed before enough specimens exist), not a
   theoretical edge case.
2. **SeaweedFS unreachable → 500 error.** `temporaryUrl()` talks to SeaweedFS to sign
   the URL; if that service is down (see `ARCHITECTURE.md`'s `seaweedfs` service), the
   call throws, uncaught, same 500 outcome.
3. **Frontend degrades silently either way.** `dashboard.tsx`'s fetch is wrapped in
   try/catch (line 721-728): a failed request only does `console.error(...)` and sets
   `loading = false` — the user sees an empty gallery carousel with no visible error,
   no retry, no distinction between "no specimens yet" and "the request failed."
4. **Presigned URLs expire after 15 minutes.** If a user leaves the homepage open that
   long without refetching, the gallery `<img>` tags will start 403ing — not handled
   (no re-fetch-on-expiry logic).

## Shared chrome (not homepage-specific — appears on every page)

`<AppSidebar />` renders on this page but isn't part of it: notifications come from
`lib/notificationStore` (a Reverb/WebSocket subscription, see `ARCHITECTURE.md`'s
`reverb` service — not a polling fetch), and the service-status indicator comes from
`hooks/use-service-status` → `GET /api/service-status`. Noted here but not traced in depth — this belongs in its own "shared chrome" audit once more pages are done, rather
than being re-derived in every per-page doc.
