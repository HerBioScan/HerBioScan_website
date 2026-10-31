# Page audit: Label Generator (`/labels`)

Same format as [`dashboard.md`](dashboard.md). No existing `DATAFLOW.md`/
`MODULE_ARCHITECTURE/` section covers label generation — it's not part of the
digitisation/SDM flows those trace, so this page doc stands alone.

- **Route**: `GET /labels` → `LabelController::index()` —
  [`routes/web.php:113`](../../herbarium_digitisation/routes/web.php#L113),
  `->name('labels.index')`, inside the same `auth` middleware group that opens at
  [`routes/web.php:34`](../../herbarium_digitisation/routes/web.php#L34) (shared with
  `/identification`, `/digitisation1`, etc.). **Does** pass server-side Inertia
  props — the full specimen list, not fetched client-side.
- **Component**: [`resources/js/pages/user/labels.tsx`](../../herbarium_digitisation/resources/js/pages/user/labels.tsx)
  — 836 lines. Two tabs: "Generate" (default) and "History".
- **Controller**: [`app/Http/Controllers/LabelController.php`](../../herbarium_digitisation/app/Http/Controllers/LabelController.php)
  — 160 lines, all four methods used by this page (confirmed by grep — no dead routes
  here).

This is a **client-side PDF label generator**: a static PDF template
(`/templates/herbarium_label_template.pdf`, a public asset) is filled in-browser via
`pdf-lib` (through [`lib/pdf/fillHerbariumLabel`](../../herbarium_digitisation/resources/js/lib/pdf/fillHerbariumLabel.ts)
and a hardcoded coordinate map,
[`lib/pdf/labelTemplateCoordinates.ts`](../../herbarium_digitisation/resources/js/lib/pdf/labelTemplateCoordinates.ts)).
**The server never generates or sees the PDF** — it only supplies field data up front
and logs a record *after* the browser has already produced and downloaded the file.

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load]
  --> GET /labels
  --> LabelController::index()  [LabelController.php:19]
  --> HerbariumSheets::query()->with('sourceImage.job.user')->orderByDesc('created_at')->get()  [Postgres]
        -- thumbnail_url = Storage::disk('s3')->temporaryUrl(..., +15min)  [SeaweedFS, presigned]
  --> Inertia prop {specimens: [...]}  -- the WHOLE table, no pagination, no search param server-side
  --> usePage().props.specimens  [labels.tsx:286]

[Template fetch, on mount, once]
  --> fetch('/templates/herbarium_label_template.pdf')   -- static public asset, NOT a Laravel route
  --> templateBytesRef (ArrayBuffer, cached for the whole session)
        -- 404/network failure --> templateStatus='missing', see Failure #1

[Mode "Existing" -> pick a specimen from the picker modal]
  --> visibleSpecimens = specimens.filter(...)   -- client-side substring filter over the FULL list already in Inertia props, no server round-trip per keystroke
  --> user clicks "Use specimen"
  --> GET /api/labels/sheets/{sheetId}
  --> LabelController::sheetFields()  [line 61]
  --> single HerbariumSheets row's fields  [Postgres]  -- read-only, does NOT touch OcrAnnotation (deliberate, see controller comment line 56-59)
        -- collection_date reduced from its padded DATETIME via collection_date_precision  [formatStoredCollectionDate(), line 91]
  --> setFields()/setExtraFields()

[Field edited, or size preset/unit changed -- live preview]
  --> 400ms debounce  [labels.tsx:458]
  --> fillHerbariumLabel({templateBytes, fieldValues: pdfFieldValues, coordinateMap, outputSizePt})   [pdf-lib, in-browser, no network]
        -- pdfFieldValues merges locality+coordinates and habitat+elevation into single printed lines  [lines 436-449]
  --> Blob -> URL.createObjectURL() -> <iframe src=...>   -- live PDF preview, previous blob URL revoked each time

[Click "Generate" / download]
  --> fillHerbariumLabel() again (same call, full-res)  --> Blob --> synthetic <a download> click --> browser saves the PDF
  --> POST /api/labels/history  {sheet_id, species_name, field_values, size_preset, output_width_mm, output_height_mm}
  --> LabelController::logGeneration()  [line 111] -- validates, creates one LabelGeneration row  [Postgres]
        -- fire-and-forget: .catch(() => {}) on the fetch, see Failure #2
  --> response {id}  -- NOT read by the frontend at all

[Switch to "History" tab]
  --> GET /api/labels/history
  --> LabelController::history()  [line 140]
  --> LabelGeneration::with('generatedByUser')->orderByDesc('generated_at')->limit(200)->get()  [Postgres]
        -- unscoped: every user's generations, not just the current user's (deliberate, per controller comment line 137-138)
  --> JSON {history: [...]}
  --> setHistory()  --> <HistoryTable>
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Generate/History tabs | Local `view` state | Pure client toggle, no URL/query-param sync (switching tabs then reloading the page always lands back on "Generate") |
| Existing/Manual mode pills | Local `mode` state | Switching modes clears `selectedSheetId`/`fields`/`extraFields` — no "are you sure" |
| Specimen picker modal + search | `specimens` Inertia prop, filtered client-side | Whole table loaded once at page load; see Failure #3 for what happens as this grows |
| Field-editing form (`SheetFieldsForm` + habitat/notes textareas) | `GET /api/labels/sheets/{id}` (existing mode) or blank (manual mode) | `genus`/`region`/`country` are excluded from this form (`LABEL_PAGE_EXCLUDED_FIELDS`, line 38) — present in the data, not on this template |
| Size preset / custom width+height | Local state, `SIZE_PRESETS_MM` constant | Not persisted anywhere — resets to A6 on reload. No link to the per-user preference pattern explored in `profile.md`; this is page-local only |
| Live PDF preview (`<iframe>`) | In-browser `pdf-lib` fill of the static template | No network call per edit — see graph |
| "Generate"/download button | Same `pdf-lib` call, triggers a browser download | See deep-dive below |
| History table | `GET /api/labels/history` | Fetched only when the History tab is opened, not pre-loaded — not the fetched-but-unused dead-data pattern seen elsewhere in this series; it's genuinely rendered |

## Deep-dive: the generate → log boundary

[`handleDownload()`](../../herbarium_digitisation/resources/js/pages/user/labels.tsx#L487)
is the one place server state changes on this page, and it's deliberately decoupled
from the thing the user actually experiences:

- The PDF is built and handed to the browser **before** the server is ever contacted
  — `logGeneration()` is a pure audit write, not a gate. If `/api/labels/history`
  POST fails for any reason (network blip, validation mismatch, 500), the `.catch(() =>
  {})` at [line 537](../../herbarium_digitisation/resources/js/pages/user/labels.tsx#L537)
  swallows it silently — the user already has their file and sees no error (see
  Failure #2).
- `logGeneration()`'s response includes the new row's `id` ([line 132](../../herbarium_digitisation/app/Http/Controllers/LabelController.php#L132))
  but the frontend never reads it — not wired to anything (e.g. no "undo"/"view this
  generation" link).
- The History table is intentionally **not** scoped to the current user
  (`generatedByUser` is included for display, but the query has no `where`) — it's a
  shared team-wide log, same design intent as `herbarium_sheet_edits` per the
  controller's own comment ([line 137-138](../../herbarium_digitisation/app/Http/Controllers/LabelController.php#L137)).

## Failure cases (verified, not hypothetical)

1. **Missing/unreachable template PDF disables generation entirely, with a visible
   banner.** If `fetch('/templates/herbarium_label_template.pdf')` fails or 404s,
   `templateStatus` becomes `'missing'`
   ([line 330-331](../../herbarium_digitisation/resources/js/pages/user/labels.tsx#L330)),
   the "Generate" button is disabled (`canDownload`, [line 545](../../herbarium_digitisation/resources/js/pages/user/labels.tsx#L545)),
   and a destructive `<Alert>` renders. This degrades visibly and correctly — unlike
   several other pages in this series, there's no silent failure here.
2. **A failed history-log write is invisible.** Per the deep-dive above — the download
   still succeeds and the user sees no indication the audit entry didn't save.
   Reasoned from code (the `.catch(() => {})`), not reproduced live.
3. **Every `herbarium_sheets` row is loaded into every page view, unpaginated,
   unfiltered server-side.** `index()` has no `limit()`/`paginate()`/search parameter
   — as the specimen count grows, this Inertia payload (plus one presigned-URL
   generation per row) grows linearly with the whole collection on every single visit
   to `/labels`, not just when the picker is opened. Reasoned from code; not load-tested
   here, but the absence of any pagination is unambiguous from `index()`'s query.
4. **Collection-date precision mismatch would silently misprint, not error.**
   `formatStoredCollectionDate()` ([line 91](../../herbarium_digitisation/app/Http/Controllers/LabelController.php#L91))
   depends on `collection_date_precision` being kept in sync with the padded
   `collection_date` DATETIME by whichever code wrote it (`PartialDate`, per the
   controller's own comment at [lines 82-89](../../herbarium_digitisation/app/Http/Controllers/LabelController.php#L82)) — if a row ever has a precision value that
   doesn't match how its date was actually padded, this method has no way to detect
   that and will format accordingly; not a crash, a silent wrong date on the printed
   label. Reasoned from code, not observed on real data.

## Shared chrome

Same `<AppSidebar />`/`<AppFooter />` as every other page — see
[`dashboard.md`](dashboard.md).
