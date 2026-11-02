# Page audit: Specimen Map (`/map`)

Same format as [`dashboard.md`](dashboard.md). Companion to
[`plantdetail.md`](plantdetail.md) (this page's "View Details" action lands there) and
[`species-distribution.md`](species-distribution.md) — **these are two genuinely
different maps, not two views of the same component**: `/map` is a plain specimen
pin/heatmap locator built on `react-leaflet` with its own bundled offline basemap data;
`/species-distribution` (already documented) is the SDM probability-raster overlay
built on a different stack. They share no code.

- **Route**: `Route::inertia('/map', 'user/map')->name('map')` —
  [`routes/web.php:48`](../../herbarium_digitisation/routes/web.php#L48), inside the
  first `auth` middleware group (opens
  [`routes/web.php:34`](../../herbarium_digitisation/routes/web.php#L34)). **No
  controller** — zero server-side props; everything is fetched client-side after mount.
- **Component**: [`resources/js/pages/user/map.tsx`](../../herbarium_digitisation/resources/js/pages/user/map.tsx)
  — 1282 lines, the largest single-page component audited in this series after
  `species.tsx`. The exported default function is still named `PlantDetails`
  ([line 881](../../herbarium_digitisation/resources/js/pages/user/map.tsx#L881)) — a
  leftover from an earlier copy/paste, harmless but worth noting since it's the kind of
  naming drift that confuses a future `grep`.
- **Data endpoint**: `GET /herbarium-sheets` →
  [`MapController::getSpecimens()`](../../herbarium_digitisation/app/Http/Controllers/MapController.php#L12)
  — registered in a *separate* `auth` group
  ([`routes/web.php:202,210`](../../herbarium_digitisation/routes/web.php#L210)), not
  the same group as the page route itself (both still just plain `auth`, so no
  practical difference).

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load]
  --> GET /herbarium-sheets  [map.tsx:895]
  --> MapController::getSpecimens()  [MapController.php:12]
  --> HerbariumSheets::select([...])->whereNotNull('latitude')->whereNotNull('longitude')
         ->limit(2000)->get()  [Postgres]
        -- hard cap at 2000 rows, added per the method's own comment
           (MapController.php:14-15) after an earlier unbounded version loaded
           everything into PHP memory -- see Failure #1, the cap itself is silent
  --> per row: image = sheet_thumbnail_path
         ? Storage::disk('s3')->temporaryUrl(path, +15min)   [SeaweedFS, presigned]
         : null
  --> JSON array of {id, name, scientific_name, family, collector, location,
         country, coords:[lat,lng], year, full_date, image}
  --> setAllSpecies(data) + derives {min,max} year bounds from the payload itself
         (not a separate query)  [map.tsx:899-913]
  --> groupedMarkers: dedupe by exact [lat,lng] key  [map.tsx:971-979]
  --> clusterGroups(): greedy pixel-distance merge at the current zoom
         (CLUSTER_PIXEL_RADIUS=20px)  [map.tsx:729-781] -- recomputed on every
         zoomend, not on every render
  --> <ClusteredMarkers> -> one <SmartMarker> per cluster

[Basemap -- fully static, no tile server, no internet]
  --> LocalBasemap (default "vector" mode): bundled world-atlas land/country
         GeoJSON (imported at build time) + a runtime-fetched, Asia-only 10m-resolution
         country layer (`/data/countries-asia-10m.json`, cached at module scope after
         first fetch) [map.tsx:335-344]
  --> RasterBasemap ("terrain" mode, toolbar toggle): a single static pre-warped
         JPEG (`/images/basemap/hypsometric-relief.jpg`, ~12MB, public dir) laid down
         with Leaflet's ImageOverlay [map.tsx:441-460]
  --> PoliticalBorders (terrain mode only, country lines): runtime-fetched
         `/data/state-boundaries.json` (Natural Earth admin-1, SEA region only,
         cached at module scope) [map.tsx:481-490]
        -- comment at map.tsx:472-480 flags admin-2 (district-level, e.g. Sarawak's
           own divisions) as deliberately out of scope: GADM has the data but its
           license is non-commercial/academic-only, a decision explicitly deferred,
           not a bug
  --> PlaceLabels: recomputed on zoomend/moveend from a bundled place-labels.json,
         greedily thinned so labels don't overlap on screen [map.tsx:635-664]
  -- every one of the above is a local static file under public/ or a build-time
     import; this page has zero runtime dependency on an internet tile provider

[Toolbar -- "Heatmap" toggle]
  --> showHeatmap=true swaps <ClusteredMarkers> out for <HeatmapLayer markers={allSpecies}>
  --> L.heatLayer(points, {...})  [leaflet.heat, client-side only, no fetch]
        -- uses the FULL allSpecies set (not the search/year-filtered visibleMarkers),
           see Failure #3

[Marker click -- single specimen]
  --> onSingleClick(rep) --> setSelectedSpecimen(rep)  (no fetch -- the clicked
         marker's own payload, already in memory from the one /herbarium-sheets call)
  --> <SpecimenDetailPanel selectedSpecimen=...>
  --> "View Details" button --> router.get('/plant-details', {sheet_id: id})
         [SpecimenDetailPanel.tsx:327-332] -- hands off to plantdetail.md's
         DetailsController::show() flow

[Marker click -- clustered group]
  --> onGroupClick(g) --> setSelectedGroup(g)
  --> <SpecimenDetailPanel selectedGroup=...> renders a pick-list; selecting one
         calls onSelectFromGroup --> setSelectedSpecimen (same path as above)

[Search box]
  --> pure client-side filter over the already-loaded allSpecies array
         (case-insensitive substring match on name), capped to 30 suggestions
         shown in the dropdown [map.tsx:1121-1129] -- no fetch, no debounce needed

[Year slider / single-year vs range toggle]
  --> pure client-side filter on the same in-memory array, no fetch
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Map pins / clusters / heatmap | `GET /herbarium-sheets` → `MapController::getSpecimens()`, one call on mount | See graph — everything downstream (search, year filter, clustering, heatmap) is a pure client-side derivation of this one response |
| Basemap (vector/terrain toggle), political borders, place labels | Bundled build-time imports + a handful of runtime-fetched static JSON/JPEG files under `public/` | **Fully offline-capable by design** — no OSM/Mapbox tile server involved anywhere on this page |
| Specimen detail panel | Client-side state from the already-loaded specimen object | No extra fetch on click — see graph |
| "View Details" hand-off | `router.get('/plant-details', {sheet_id})` | See [`plantdetail.md`](plantdetail.md) for what happens next |
| Search dropdown / year slider / reset | Pure client-side filtering of `allSpecies` | No fetch |

## Failure cases (verified, not hypothetical)

1. **The 2000-row cap is silent.** `getSpecimens()`'s own comment
   ([`MapController.php:14-15`](../../herbarium_digitisation/app/Http/Controllers/MapController.php#L14))
   documents the `limit(2000)` as a deliberate fix for a prior unbounded-memory bug,
   but nothing in the JSON response or the frontend conveys "showing 2000 of N" —
   `map.tsx` just renders whatever it gets. If the `herbarium_sheets` table ever
   exceeds 2000 geotagged rows, specimens past the cut silently never appear on the
   map, with no indicator. Reasoned from code (no `COUNT` query anywhere, no
   truncation banner in the component), not reproduced live since the current dataset
   size wasn't checked against the cap.
2. **`loading` state is set but never read.** `map.tsx:885` declares
   `const [loading, setLoading] = useState(true)` and it's flipped to `false` in both
   the success and error branches of the fetch
   ([map.tsx:915](../../herbarium_digitisation/resources/js/pages/user/map.tsx#L915),
   [918](../../herbarium_digitisation/resources/js/pages/user/map.tsx#L918)), but no
   JSX anywhere in the file reads it — there is no loading spinner or skeleton; the
   map just renders empty (no markers, default SEA-bounds view) until the fetch
   resolves. Dead state, same recurring pattern as fetched-but-unused data found on
   several other pages in this series.
3. **Heatmap mode ignores the active search/year filter.** `<HeatmapLayer
   markers={allSpecies}>` ([map.tsx:1033](../../herbarium_digitisation/resources/js/pages/user/map.tsx#L1033))
   is passed the full unfiltered dataset, while pin mode
   (`<ClusteredMarkers groups={groupedMarkers}>`, built from `visibleMarkers`) respects
   the search term and year range. Switching to heatmap while a filter is active
   silently reverts to showing every specimen's density, not the filtered subset —
   verified by reading both code paths side by side, not reproduced live.
4. **Generic silent failure on fetch error.** The `/herbarium-sheets` fetch's
   `catch` block ([map.tsx:916-919](../../herbarium_digitisation/resources/js/pages/user/map.tsx#L916))
   only does `console.error('Database connection failed:', error)` and clears
   `loading` — same pattern `dashboard.md`'s Failure #3 and `map.tsx`'s own history
   already established elsewhere in this series: a network or 500 error leaves the
   user looking at an empty map with no visible error state or retry affordance.
5. **No per-user/ownership scoping — by design, not a bug.** `getSpecimens()` has no
   `user_id` filter of any kind; every signed-in user sees every geotagged specimen.
   Consistent with `plantdetail.md`'s finding that herbarium specimens are a shared
   collection by design (contrast with the real digitisation-job IDORs documented in
   `digitisation1.md`/`job.md`/`job-review.md`), so this is noted for completeness, not
   flagged as a vulnerability.

## Shared chrome

Same `<AppSidebar />`/`<AppFooter />` as every other page — see
[`dashboard.md`](dashboard.md). Both are present here (the footer via a locally
styled `MapFooter` wrapper, [map.tsx:1276](../../herbarium_digitisation/resources/js/pages/user/map.tsx#L1276)) —
unlike `job-review.md`, which this series found missing its footer entirely.
