# Page audit: Statistics (`/stats`)

Same format as [`dashboard.md`](dashboard.md). `DATAFLOW.md` doesn't cover this page —
its own "Known gaps" section explicitly defers stats queries to a separate memory note
"not re-verified for this doc" — and none of the `MODULE_ARCHITECTURE/` docs touch
reporting either, so this page audit is the first real trace of its backend. Treat
`DATAFLOW.md`'s gap note as superseded by this file for anything stats-related.

- **Route**: `Route::inertia('/stats', 'user/stats')->name('stats')` —
  [`routes/web.php:109`](../../herbarium_digitisation/routes/web.php#L109), inside the
  first `auth` middleware group (opens
  [`routes/web.php:34`](../../herbarium_digitisation/routes/web.php#L34)). **No
  controller** — Inertia renders with zero server-side props; everything is fetched
  client-side after mount (same pattern as `dashboard.md`/`species-distribution.md`).
- **Component**: [`resources/js/pages/user/stats.tsx`](../../herbarium_digitisation/resources/js/pages/user/stats.tsx)
  — 1517 lines. Renders via Recharts v3 (`LineChart`, 3x `BarChart`) plus one custom,
  non-Recharts grid for a seasonality heatmap, a filter bar, and a sortable/paginated
  records table.
- **Backend**: both data endpoints are on
  [`StatsController`](../../herbarium_digitisation/app/Http/Controllers/StatsController.php)
  — `getStats()` (line 10) and `getRecords()` (line 134) — registered at
  [`routes/web.php:223-224`](../../herbarium_digitisation/routes/web.php#L223), inside a
  *second*, separate `auth` group (opens
  [`routes/web.php:202`](../../herbarium_digitisation/routes/web.php#L202)). That
  group's own comment (lines 199-201) notes these endpoints "used to sit outside every
  auth group, so a guest could read every specimen, its location and the species
  statistics" — now fixed. The same controller's `getDashboardData()` (line 179) backs
  `/home-data` for the homepage and is already fully traced in `dashboard.md`; not
  re-covered here.

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page mount, and again whenever `selectedCountry`/`coordsFilter` change]
  --> GET /stats-data   (?country=&has_coords=)
  --> StatsController::getStats()
  --> HerbariumSheets::query()  [Postgres], rebuilt via a `$base()` closure so every
      aggregate below gets its own clean, filtered query builder -- 11 separate
      queries per request, see deep-dive below
        |-- total, no_coords, with_coords, with_images, without_images
        |-- with_colour_corrected_images  <- whereHas('sourceImage', cc_decision='corrected')
        |-- by_collection_year  -- EXTRACT(YEAR FROM collection_date), grouped
        |-- by_family  -- top 10 families  <- fetched but NEVER rendered, see table below
        |-- by_species, by_collector, by_country  -- top 10 each, TRIM()'d
        |-- by_season  -- year+month grouped in SQL, re-bucketed into a decade x month
        |      grid in PHP afterwards, zero-filled so gaps are visible
        |-- all_countries  -- always unfiltered -- populates the country dropdown
  --> JSON {total, no_coords, with_coords, with_images, without_images,
            with_colour_corrected_images, by_collection_year, by_family, by_species,
            by_collector, by_country, by_season, all_countries}
  --> setData() + setAllCountries()   <- countries list only stored on first successful
          response (prev.length guard), since the backend always returns it unfiltered
  --> toYearArray() / toNameCountArray() / toSeasonGrid()  reshape the JSON client-side
  --> stat cards, "activity" line chart, 3 bar charts, seasonality heatmap

[Page mount, and again whenever selectedCountry/coordsFilter/tablePage/sortCol/sortDir change]
  --> GET /stats-records   (?country=&has_coords=&page=&sort_by=&sort_dir=)
  --> StatsController::getRecords()
  --> HerbariumSheets::query()->leftJoin('institutions', ...)  [Postgres], same two
      filters, sort column resolved against a server-side whitelist, OFFSET/LIMIT 25
  --> JSON {records, total, page, per_page, total_pages}
  --> setTableData() / setTableTotal() / setTablePages()
  --> records table rows + <Pagination>

[selectedCountry or coordsFilter changes]
  --> setTablePage(1)   -- local reset only; makes the effect above re-fire at page 1

[User clicks a table row]
  --> router.get('/plant-details', { sheet_id })
  --> navigates to DetailsController::show()  -- separate page, out of scope here

[Seasonality heatmap's century <select>]
  --> setSeasonCentury()  -- local-only, filters seasonData.decades client-side, no fetch

[Stat-card "with/without/colour-corrected" <select>s]
  --> setCoordsCardMode()/setImagesCardMode()  -- local-only, re-picks which already-
      fetched number to show, no fetch
```

## Section-by-section data sources

| Section                                                     | Source                                                    | Notes                                                                                                                                                                                                                                       |
| ------------------------------------------------------------ | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Country / coordinates filter bar                              | Local state (`selectedCountry`, `coordsFilter`)              | Drives both `/stats-data` and `/stats-records` refetches on every change; "Clear" button resets both at once                                                                                                                                 |
| 3 stat cards (Total / Coordinates / Images)                   | `GET /stats-data`                                            | The Coordinates and Images cards each have a `<select>` that only toggles which already-fetched number is displayed (`with`/`without`/`colourCorrected`) — no extra request per toggle                                                     |
| "Activity" chart                                               | `GET /stats-data` → `by_collection_year`                    | Code comment at [`stats.tsx:953`](../../herbarium_digitisation/resources/js/pages/user/stats.tsx#L953) calls it a "Full-width area chart", but it's actually a Recharts `<LineChart>`/`<Line>` ([`stats.tsx:959-1001`](../../herbarium_digitisation/resources/js/pages/user/stats.tsx#L959)) — the comment doesn't match the implementation |
| Top Species bar chart                                          | `GET /stats-data` → `by_species` (top 10, `TRIM()`'d)       | [`stats.tsx:1006-1060`](../../herbarium_digitisation/resources/js/pages/user/stats.tsx#L1006)                                                                                                                                                 |
| Top Collectors bar chart                                       | `GET /stats-data` → `by_collector` (top 10, `TRIM()`'d)     | [`stats.tsx:1063-1123`](../../herbarium_digitisation/resources/js/pages/user/stats.tsx#L1063)                                                                                                                                                 |
| By Country bar chart                                            | `GET /stats-data` → `by_country` (top 10)                   | [`stats.tsx:1125-1184`](../../herbarium_digitisation/resources/js/pages/user/stats.tsx#L1125) — first bar always rendered gold regardless of its value                                                                                       |
| **Coordinate Coverage pie chart**                         | `GET /stats-data` → `with_coords`/`no_coords`                | **Dead/disabled.** `coordPieData` is computed ([`stats.tsx:768-773`](../../herbarium_digitisation/resources/js/pages/user/stats.tsx#L768)) but the entire chart's JSX is commented out ([`stats.tsx:1186-1219`](../../herbarium_digitisation/resources/js/pages/user/stats.tsx#L1186)) — never rendered |
| **Family breakdown**                                      | `GET /stats-data` → `by_family`                              | **Fully dead.** Backend computes top-10 families ([`StatsController.php:44-50`](../../herbarium_digitisation/app/Http/Controllers/StatsController.php#L44)), frontend parses it into `familyData` ([`stats.tsx:714`](../../herbarium_digitisation/resources/js/pages/user/stats.tsx#L714)) and even defines a dedicated 10-colour `FAMILY_COLORS` palette for it ([`stats.tsx:403-414`](../../herbarium_digitisation/resources/js/pages/user/stats.tsx#L403)) — no chart anywhere in the component reads either `familyData` or `FAMILY_COLORS` |
| Seasonality heatmap (custom grid, **not** Recharts)            | `GET /stats-data` → `by_season`                              | [`stats.tsx:1222-1303`](../../herbarium_digitisation/resources/js/pages/user/stats.tsx#L1222) — its own century filter is local-only (no re-fetch); the decade/month grid is zero-filled server-side in PHP so gaps show as empty, not missing |
| Records table                                                   | `GET /stats-records`                                          | [`stats.tsx:1305-1512`](../../herbarium_digitisation/resources/js/pages/user/stats.tsx#L1305) — sortable columns (server-whitelisted), paginated 25/page; row click navigates to `/plant-details?sheet_id=`                                  |

## The main fetch: `GET /stats-data` → `StatsController::getStats()`

- [`StatsController.php:10-132`](../../herbarium_digitisation/app/Http/Controllers/StatsController.php#L10).
  A `$base()` closure (lines 17-30) returns a fresh `HerbariumSheets` query builder with
  the `country`/`has_coords` filters pre-applied; it's called **11 separate times**
  (lines 32, 33, 37, 44, 52, 61, 70, 82, 119, 120, 122) to build each aggregate, so one
  `/stats-data` request is 11+ independent round trips to Postgres rather than one
  combined query — no caching layer in front of it. Fine at current data volumes, worth
  revisiting if `herbarium_sheets` grows large or this endpoint gets hit often (inferred
  from the code, not load-tested).
- `by_collection_year`/`by_season` both use `EXTRACT(YEAR FROM collection_date)` /
  `EXTRACT(MONTH FROM ...)` — Postgres-specific raw SQL (`selectRaw`), consistent with
  every other page in this series confirming a Postgres backend.
- The season grid (lines 82-106) is genuinely two-step: SQL groups by `(year, month)`
  into flat rows, then PHP re-buckets each row into `$bySeason[$decade][$month]` and
  zero-fills every month for every decade in range — done so the frontend heatmap can
  render missing months as *present-with-zero* rather than *absent*.
- `all_countries` (lines 109-113) is **always** computed unfiltered regardless of the
  request's own filters — intentional, since it populates the filter dropdown itself
  (confirmed by the frontend's "only store from the first response" guard at
  [`stats.tsx:662-666`](../../herbarium_digitisation/resources/js/pages/user/stats.tsx#L662)).
- `getRecords()` ([`StatsController.php:134-177`](../../herbarium_digitisation/app/Http/Controllers/StatsController.php#L134))
  resolves `sort_by` against a hardcoded whitelist (`$allowedSortCols`, lines 156-162)
  before using it in `orderBy()`, falling back to `sheet_id` for anything unrecognized —
  safe against arbitrary-column-name injection via the query string.

## Failure cases (verified, not hypothetical)

1. **A failed `/stats-data` or `/stats-records` request degrades completely silently.**
   Both `axios.get` calls are wrapped in a `.catch()` that only does
   `console.error(...)` and flips the relevant loading flag to `false`
   ([`stats.tsx:669-672`](../../herbarium_digitisation/resources/js/pages/user/stats.tsx#L669),
   [`stats.tsx:691-694`](../../herbarium_digitisation/resources/js/pages/user/stats.tsx#L691)).
   `data`/`tableData` are left exactly as they were — on first load that's `null`/`[]` —
   so the user sees stat cards stuck at `—`, every chart rendering empty, and a "no
   records" table, with nothing distinguishing "an error happened" from "there's
   genuinely no data yet". Same silent-degradation pattern already found on
   `dashboard.md` and `species-distribution.md`.
2. By contrast — **verified, not a failure** — every aggregation in `getStats()`
   degrades gracefully on an empty/zero-row dataset: `toYearArray()` and
   `toNameCountArray()` both return `[]` cleanly when their input object is empty
   ([`stats.tsx:418-437`](../../herbarium_digitisation/resources/js/pages/user/stats.tsx#L418)),
   and `getRecords()`'s `ceil($total / $perPage)` yields `total_pages = 0` for zero rows,
   which `<Pagination>` explicitly renders as nothing
   (`if (totalPages <= 1) return null`). No equivalent to the homepage's
   `rand()`-underflow crash (`dashboard.md` failure #1) exists on this page.

## Shared chrome

Same `<AppSidebar />`/`<AppFooter />` as every other page — not re-traced here, see
[`dashboard.md`](dashboard.md).
