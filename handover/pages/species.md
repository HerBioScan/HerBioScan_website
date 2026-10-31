# Page audit: Species Catalogue (`/species`)

Same format as [`dashboard.md`](dashboard.md). No existing `DATAFLOW.md`/
`MODULE_ARCHITECTURE/` section covers this page directly — note in passing that it
reads through `WfoSpeciesLookupService` (the consumer side of
[`admin-wfo-import.md`](admin-wfo-import.md)'s WFO backbone) for synonym lookups, but
that only happens on the per-species detail page, not here.

This catalogue's "By Species" rows link out to **[`species-detail.md`](species-detail.md)**
(`/species/{plantId}`) and its "By Specimen" rows link out to
**[`plantdetail.md`](plantdetail.md)** (`/plant-details?sheet_id=`) — both out of
scope here, mentioned only as hand-offs.

- **Route**: `GET /species` → `SpeciesController::index()` —
  [`routes/web.php:51`](../../herbarium_digitisation/routes/web.php#L51), `auth`-gated.
  **Passes real server-side Inertia props** (unlike most pages in this series) —
  [`app/Http/Controllers/SpeciesController.php:50-58`](../../herbarium_digitisation/app/Http/Controllers/SpeciesController.php#L50).
- **Component**: [`resources/js/pages/user/species.tsx`](../../herbarium_digitisation/resources/js/pages/user/species.tsx)
  — 1768 lines, the largest single page in the app. Every filter/search/pagination/
  view-mode change is a full `router.get('/species', ...)` round-trip
  ([line 1007](../../herbarium_digitisation/resources/js/pages/user/species.tsx#L1007)),
  not a client-side re-slice of already-fetched data.
- **Controller**: [`app/Http/Controllers/SpeciesController.php`](../../herbarium_digitisation/app/Http/Controllers/SpeciesController.php) — 474 lines.

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load / any filter, search, tab, page, or view-mode change]
  --> GET /species?tab=&page=&per_page=&q=&attrs=&ranges=&mine=
  --> SpeciesController::index()  [line 31]
  --> SpeciesAttribute::withCount('species')->get()  [Postgres]  -- species_count computed but never rendered, see below
  --> tab === 'species' ? paginatedSpecies() : paginatedSpecimens()   -- only the active tab's query runs; the other returns an empty stub (emptyMeta())

      paginatedSpecies()  [line 80]
        --> PlantSpecies::with('traits')  [Postgres]
              |-- q: LOWER(scientific_name) LIKE %q%
              |-- attrs: whereHas('traits', ...) per category group -- OR within a category, AND across categories
        --> if `ranges` present: pull ALL candidates' measurement averages first, filter in PHP, THEN paginate
              -- range filtering needs every candidate's average before slicing, so it can't defer to just the current page
        --> else: paginate first, then fetch averages only for the page's plant_ids
        --> per-plant thumbnail: HerbariumSheets lookup, signedUrl() with a 10-min Cache::remember wrapper around the 15-min presigned URL  [SeaweedFS, presigned + cached]
        --> sheets_count, measurements, attribute_ids attached per row

      paginatedSpecimens()  [line 168]
        --> HerbariumSheets::with(sourceImage.job.user, lastAnnotatedBy)  [Postgres]
              |-- mine=1: whereHas('sourceImage.job', user_id = current user)
              |-- q: scientific_name OR collector_name LIKE
        --> if ?highlight=<sheet_id> and no explicit ?page: count rows ranking ahead of that sheet, compute which page it falls on, jump straight there
              -- lets the annotation editor redirect back here with the just-saved specimen already in view, not buried on whatever page it happens to land on
        --> per-row thumbnail via same signedUrl() cache

  --> Inertia props {species, speciesMeta, specimens, specimensMeta, attributes, speciesAttributeMap, measurementBounds}
  --> setCatalogMode / setViewMode / setMineOnly local state sync
  --> <FilterPill> tabs, grid or list row renderer (view-mode dependent, lines 1537 / 1640)

[Species-tab filter drawer: attribute checkboxes + per-organ measurement range sliders]
  --> openDrawer() -- client-only, no fetch; speciesAttributeMap (plant_id -> attribute_id[]) and measurementBounds (global min/max per organ/field) were already in the initial page props specifically so the drawer can compute which combinations exist without a round trip
  --> on "Apply": navigate({ranges, attrs, page: 1})  -- re-enters the graph above as a fresh GET

[Returning from the annotation editor after a save]
  --> URL carries ?saved=1&highlight=<sheet_id>  -- consumed client-side (line 912) to show a "saved" banner and scroll/jump to that row; the highlight query param is then stripped from the URL via history.replaceState, not a server round trip
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| "By Species" / "By Specimen" tabs | `catalogMode` state + `?tab=` param | Full server round-trip per switch, not a client toggle |
| Search box | `q` param, server-side `LOWER(...) LIKE` | Not client-side filtering — placeholder text itself changes per tab ([line 1246](../../herbarium_digitisation/resources/js/pages/user/species.tsx#L1246)) |
| "My uploads only" pill (Specimens tab only) | `mine` param → `whereHas('sourceImage.job', ...)` | Only meaningful on the Specimens tab; hidden on Species tab |
| Filter drawer (Species tab): attribute checkboxes | `attributes` + `speciesAttributeMap` props, computed client-side, applied server-side on submit | See deep-dive below |
| Filter drawer: measurement range sliders | `measurementBounds` prop seeds slider min/max; `ranges` param on submit | Per-organ (leaf/flower/etc.) min/max filters, PHP-side filtering (not SQL) since it's a per-plant average |
| Grid / List view toggle | `viewMode` state, changes `per_page` sent to the server | See deep-dive below — this is **not** a client-side layout toggle, it changes what's fetched |
| Species/specimen cards or rows | `species`/`specimens` + `*Meta` props | Thumbnails are presigned SeaweedFS URLs, server-cached 10 min ([`signedUrl()`, line 360](../../herbarium_digitisation/app/Http/Controllers/SpeciesController.php#L360)) |
| "Edited" badge on a specimen row | `last_annotated_at`/`last_annotated_by_name` fields | Genuinely rendered (lines 1671-1672), not dead |
| Pagination controls | `speciesMeta`/`specimensMeta` (`page`/`totalPages`) | Standard page-param pagination |

## Deep-dive: "Grid"/"List" is a per_page switch, not a layout toggle

The two view-mode buttons look like a cosmetic grid-vs-table layout switch, but
clicking either one changes `per_page` sent to the server and triggers a full refetch
([`navigate()`, lines 982-1007](../../herbarium_digitisation/resources/js/pages/user/species.tsx#L982)):
`grid` requests `PAGE_SIZE` (10, [line 30](../../herbarium_digitisation/resources/js/pages/user/species.tsx#L30));
`list` requests `LIST_VIEW_PER_PAGE` (1000, [line 31](../../herbarium_digitisation/resources/js/pages/user/species.tsx#L31)),
capped server-side at `MAX_PER_PAGE` (also 1000,
[`SpeciesController.php:23`](../../herbarium_digitisation/app/Http/Controllers/SpeciesController.php#L23)).
So "List" view is really "fetch (almost) everything matching the current filters in
one request, unpaginated in practice" — fine for the common case, but see Failure #1
for what happens if a filter still matches more than 1000 rows.

## Failure cases (verified, not hypothetical)

1. **List view silently truncates past 1000 rows.** `MAX_PER_PAGE` hard-caps
   `per_page` server-side regardless of what the client asks for
   ([`SpeciesController.php:34`](../../herbarium_digitisation/app/Http/Controllers/SpeciesController.php#L34)).
   If more than 1000 species/specimens match the current search+filters, "List" view
   just shows the first 1000 by sort order with no indicator that rows were cut off —
   `totalPages` would correctly say there's a page 2, but the UI's List mode has no
   visible pager cue prompting the user to look for one. Reasoned from code, not
   reproduced against a dataset that large.
2. **`species_count` is computed but never rendered.** `SpeciesAttribute::withCount('species')`
   ([`SpeciesController.php:37`](../../herbarium_digitisation/app/Http/Controllers/SpeciesController.php#L37))
   adds a `species_count` field to every attribute sent to the frontend; `species.tsx`
   declares it in its `Attribute` type ([line 63](../../herbarium_digitisation/resources/js/pages/user/species.tsx#L63))
   but never reads it anywhere else in the file — a harmless but wasted `COUNT(*)`
   per attribute on every page load, same fetched-but-unused pattern found on several
   other pages in this series.
3. **Reference images rely on a filesystem glob with a naming convention, not a DB
   column** — not this page's own failure mode (that's `species-detail.tsx`'s
   `referenceImages`, [`SpeciesController.php:328`](../../herbarium_digitisation/app/Http/Controllers/SpeciesController.php#L328)),
   but worth flagging here since it's the same controller: a species whose
   `scientific_name` doesn't match its reference-image filename's `Genus_epithet_`
   prefix exactly (case, spacing) will silently show no reference images, no error.
   Out of this page's scope to trace further — noted for whoever writes `species-detail.md`.
4. **Range filtering is O(all matching candidates) before pagination.** When any
   measurement-range filter is active, `paginatedSpecies()` must compute every
   candidate's measurement averages *before* it can decide the page slice
   ([lines 106-121](../../herbarium_digitisation/app/Http/Controllers/SpeciesController.php#L106)) —
   a comment in the code itself acknowledges this tradeoff. Not a bug, but a
   real latency cliff compared to the no-range-filter path, which only averages the
   current page's rows. Reasoned from code, not benchmarked.

## Shared chrome

Same `<AppSidebar />`/`<AppFooter />` as every other page — see [`dashboard.md`](dashboard.md).
