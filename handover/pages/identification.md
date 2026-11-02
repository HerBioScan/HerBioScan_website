# Page audit: Species Identification (`/identification`)

Same format as [`dashboard.md`](dashboard.md). Companion to [`DATAFLOW.md`](../DATAFLOW.md)
§2 ("Species identification (separate, synchronous)") and
[`MODULE_ARCHITECTURE/SPECIES_IDENTIFICATION.md`](../MODULE_ARCHITECTURE/SPECIES_IDENTIFICATION.md)
(Stage A/Stage 2 model internals, confidence-score limitations) — this file covers
what the page itself calls and the shape of what comes back, not the model pipeline.

**Correction to `DATAFLOW.md`'s framing**: "synchronous" there describes
`ProcessIdentificationJob`'s *handler* blocking on the microservice HTTP calls — the
job itself is still dispatched onto a real queue
(`ProcessIdentificationJob::dispatch($id)->onConnection('identification_database')->onQueue('identification')`,
[`PredictController.php:47-49`](../../herbarium_digitisation/app/Http/Controllers/PredictController.php#L47)).
`identify()` returns a `request_id` immediately; the frontend learns completion via a
WebSocket event with a polling fallback (see dataflow graph).

- **Route (upload view)**: `Route::inertia('/identification', 'user/identification')` —
  [`routes/web.php:45`](../../herbarium_digitisation/routes/web.php#L45), first `auth`
  group. No props.
- **Route (history view)**: `GET /identification/{id}` — an inline closure, not
  `Route::inertia` —
  [`routes/web.php:203-207`](../../herbarium_digitisation/routes/web.php#L203):
  `Inertia::render('user/identification', ['id' => $id])`. `$id` is an
  **`identification_requests.id`** (a past identification job), not a specimen/plant
  ID — confirmed from the component:
  `isHistoryView = !!id` ([`identification.tsx:985-987`](../../herbarium_digitisation/resources/js/pages/user/identification.tsx#L985)).
- **Component**: [`resources/js/pages/user/identification.tsx`](../../herbarium_digitisation/resources/js/pages/user/identification.tsx)
  — 2634 lines. `id` is read from `usePage().props`, not a function argument — the
  component itself is declared with no props at all
  ([`identification.tsx:923`](../../herbarium_digitisation/resources/js/pages/user/identification.tsx#L923)).
- **Controller**: [`app/Http/Controllers/PredictController.php`](../../herbarium_digitisation/app/Http/Controllers/PredictController.php)
  (upload/status/confirm/retry). **Not used by this page** despite living next to it
  in `routes/web.php`: `GET /api/identification-dashboard` →
  `PredictionDashboardController::index()` is called by
  [`history.tsx:450`](../../herbarium_digitisation/resources/js/pages/user/history.tsx#L450),
  a different page — don't confuse the two.

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load, no id — fresh upload screen]
  --> no fetch at all until a file is picked

[Page load, /identification/{id} — history view]
  --> loadRequest(id)  [identification.tsx:1060, fired by a useEffect keyed on `id`]
  --> GET /api/identification-status/{id}
  --> PredictController::status()  [PredictController.php:95]
  --> IdentificationRequest::with('predictions')->findOrFail($id)  [Postgres]
        -- model $appends auto-computes image_url/heatmap_url/is_stuck via accessors
           (IdentificationRequest.php:35-39,61-102) -- SeaweedFS presigned, +15min
  --> JSON {...request fields, predictions: [...], image_url, heatmap_url, is_stuck}
        -- controller ALSO re-overwrites heatmap_url with a second, independently-signed
           URL (PredictController.php:102-104) -- redundant, same path, see Failure #5
  --> branches on data.status: completed/corrected -> show predictions+heatmap;
      processing/pending -> setRequestId(data.id) and fall into the polling/WebSocket
      block below; failed -> show jobFailed + error_message

[Single-image upload — drag/drop or file picker, one file]
  --> submitSingle(file)  [identification.tsx:1459]
  --> POST /api/identify  (multipart, field "file", max 50MB, mimes jpg/jpeg/png/tiff/tif)
  --> PredictController::identify()  [PredictController.php:24]
  --> $file->store('identification_pipeline/uploads', 's3')   [SeaweedFS]
        -- s3 disk has 'throw'=>false; a failed write returns false, not an exception
           -- caught explicitly, see Failure #1
  --> IdentificationRequest::create(['status' => 'pending', ...])  [Postgres]
  --> ProcessIdentificationJob::dispatch($id)->onConnection('identification_database')->onQueue('identification')
        -- queued, NOT inline -- the HTTP response returns right after this dispatch
  --> ProcessIdentificationJob::pushNotification(..., 'submitted', ...)  -- DB notification row + broadcast (best-effort, see job's own try/catch)
  --> JSON {request_id}
  --> setRequestId(request_id)  -- triggers the WebSocket+polling block below

  [ASYNC, on a queue worker, whenever it picks the job up]
  --> ProcessIdentificationJob::handle()  [ProcessIdentificationJob.php:42]
  --> status -> 'processing'
  --> Http::attach(file)->post($aiIdentificationUrl.'/predict')   [ai-identification service, port 8001 -- MODULE_ARCHITECTURE/SPECIES_IDENTIFICATION.md]
        |-- no 'predictions' key in response => Stage A rejected the image -> status 'failed', notification pushed, job ends here (not an exception, not retried)
  --> Http::attach(file)->post($aiIdentificationUrl.'/heatmap')
        -- base64 PNG decoded and stored to SeaweedFS at identification_pipeline/heatmaps/{id}.png
  --> IdentificationRequest::update(['status'=>'completed', 'predicted_species', 'confidence', 'heatmap_path'])  [Postgres]
  --> IdentificationPrediction::create() per top-K prediction (species/confidence/rank/class_index)  [Postgres]
  --> pushNotification('completed', ...)  -- DB row update-in-place + best-effort broadcast(IdentificationStatusUpdated)
        -- on ConnectionException/any Exception: retried up to 3x with [30s,60s,120s] backoff; only marked
           permanently 'failed' once attempts are exhausted (ProcessIdentificationJob.php:169-193)

[Waiting for completion — dual mechanism, both active simultaneously while predictionLoading]
  --> WebSocket: window.Echo.private(`identification.user.${userId}`).listen('.IdentificationStatusUpdated', ...)  [identification.tsx:1117-1166]
        -- on completed/failed: ONE fetch to /api/identification-status/{id} for full data, then leaves the channel
  --> 15s poll (fallback): setInterval -> GET /api/identification-status/{requestId}  [identification.tsx:1171-1205]
        -- explicit comment: covers a missed/failed broadcast (e.g. Reverb hiccup); also the only path that
           refreshes jobMeta.is_stuck while still pending/processing

[Batch upload — 2+ files]
  --> submitBatch(files)  [identification.tsx:1479] -- 3 concurrent "workers" pulling from a shared index
  --> POST /api/identify per file (same identify() as above, one IdentificationRequest row each)
  --> 4s poll, up to 10 unfinished items per tick: GET /api/identification-status/{id} per item  [identification.tsx:1342-1375]
        -- batch items do NOT get the WebSocket treatment -- polling only

[Species dropdown opened — human-in-the-loop correction]
  --> ensureSpeciesLoaded()  [identification.tsx:1216] -- fires once, lazily
  --> GET /api/species-labels
  --> IdentificationSpeciesController::index()  [IdentificationSpeciesController.php:14]
  --> SpeciesCatalogService->entries()  -- names only, trimmed payload
        -- ETag + `Cache-Control: private, max-age=3600` set on the response (lines 28-30)
  --> setSpeciesOptions(data)

[User types/selects a species name in the correction box]
  --> 400ms debounce  [identification.tsx:1242]
  --> GET /api/species-check?name=...
  --> SpeciesLookupController::check()  -- not read in depth here
  --> setSpeciesInfo(data)  -- synonym/model-coverage info shown inline

[Confirm species — "Save correction"]
  --> handleConfirmSpecies()  [identification.tsx:1571] -- uses requestId, or `id` in history view
  --> POST /api/confirm-identification {request_id, corrected_species}
  --> PredictController::confirmIdentification()  [PredictController.php:107]
        -- role split: a junior_botanist may confirm once, but an already-confirmed request
           (is_corrected) returns 403 for them (User::canChangeConfirmedSpecies()); the page
           disables the confirm button for them in that state. Senior/admin can change it.
  --> PlantSpeciesResolutionService::resolveForConfirmation(name, predicted_species)
        -- a SIBLING method to the one DATAFLOW.md step 6 uses for digitisation -- this one
           writes ONLY to identification_requests (corrected_species/correction_note/
           is_corrected/corrected_by/corrected_at), never to herbarium_sheets
        -- null resolution (name not in World Flora Online) -> 422, frontend shows via alert()
  --> JSON {success, species, note, message}
  --> setConfirmationMessage(data.message)

[Retry a failed/stuck job]
  --> handleRetryStuckJob()  [identification.tsx:1620]
  --> POST /api/identify/{id}/retry
  --> PredictController::retry()  [PredictController.php:63]
        -- 422 unless status==='failed' OR is_stuck (pending/processing with no update in 3 min, IdentificationRequest.php:95-102)
  --> status reset to 'pending', re-dispatched exactly like a fresh upload
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Upload dropzone / file picker | Static UI; client-side filter (`filterImages`, size/type) before any request | Rejected/oversized files never reach `/api/identify` |
| Prediction result panel (species, confidence, refs) | `GET /api/identification-status/{id}` (initial load or poll/WebSocket refresh) | See deep-dive in the graph above |
| Heatmap image | Same endpoint, `heatmap_url` — **computed twice** per response, see Failure #5 | SeaweedFS presigned, 15-minute expiry, same pattern as every other image flow in this app |
| Batch upload queue strip | Local `batch` state + 4s poll per unfinished item | No WebSocket for batch items — polling-only |
| Species correction dropdown | `GET /api/species-labels`, lazy + ETag-cached 1hr | See graph |
| Synonym/coverage info box | `GET /api/species-check?name=` debounced 400ms | `SpeciesLookupController` not traced in depth here |
| "Leave page?" warning | Pure client guard (`beforeunload` + Inertia `router.on('before')`) while a file is uploading/queued, pre-`request_id` | No backend involvement |
| Notification bell (job status) | Shared app chrome — see "Shared chrome" below | Not specific to this page |

## Failure cases (verified, not hypothetical)

1. **SeaweedFS write failure → clean 503, not a crash.** The `s3` disk has
   `'throw' => false`; `identify()` explicitly checks `$path === false` and returns a
   JSON 503 before ever creating an `IdentificationRequest` row or queuing a job —
   [`PredictController.php:33-39`](../../herbarium_digitisation/app/Http/Controllers/PredictController.php#L33).
2. **Stage A rejection is a silent "failed" status, not an HTTP error.** If the
   `ai-identification` `/predict` response has no `predictions` key, the job marks the
   request `failed` with the service's own message and returns — no exception thrown,
   so this does **not** count against the 3-attempt retry budget
   ([`ProcessIdentificationJob.php:91-100`](../../herbarium_digitisation/app/Jobs/ProcessIdentificationJob.php#L91)).
3. **No queue worker running → job sits `pending` forever, detected only by a
   3-minute staleness heuristic.** `is_stuck` just checks "still pending/processing
   and `updated_at` is 3+ minutes old"
   ([`IdentificationRequest.php:95-102`](../../herbarium_digitisation/app/Models/IdentificationRequest.php#L95))
   — there's no actual worker-health check. Recovery is entirely manual: the user
   must notice the "may be stuck" UI and click retry; nothing auto-retries a silently
   stalled job.
4. **Broadcast failure is swallowed by design, and the polling fallback has a real
   gap for batch items.** `pushNotification()` catches any broadcast exception
   (e.g. Reverb down) and logs a warning only — correct for the single-item flow,
   which has the 15s poll as backup. But **batch items never subscribe to the
   WebSocket at all**, so if a batch item's broadcast is the only thing that would've
   told the UI it's done, the 4s batch poll is the sole mechanism — fine as long as
   that interval is running, but there's no equivalent "stuck" indicator for batch
   items the way there is for the single-item/history view (`is_stuck` is only acted
   on in the single-item UI). Reasoned from code, not reproduced live.
5. **`heatmap_url` is computed twice per `status()` response, from the same path.**
   `IdentificationRequest`'s `$appends` already includes `heatmap_url` via its own
   accessor ([`IdentificationRequest.php:35-39,77-87`](../../herbarium_digitisation/app/Models/IdentificationRequest.php#L35)),
   so `$request->toArray()` generates one presigned SeaweedFS URL; `status()` then
   immediately overwrites that key with a second, independently-signed URL for the
   identical `heatmap_path`
   ([`PredictController.php:100-104`](../../herbarium_digitisation/app/Http/Controllers/PredictController.php#L100)).
   Harmless (both URLs work, same file), but it's one extra SeaweedFS signing call on
   every single status poll — and this endpoint is polled every 15s (or 4s per batch
   item) while a job is active.
6. **Confirmation/retry errors surface via `alert()`.** Both
   `handleConfirmSpecies()` and `handleRetryStuckJob()` fall back to a native
   browser `alert()` on a non-OK response or network error
   ([`identification.tsx:1599`](../../herbarium_digitisation/resources/js/pages/user/identification.tsx#L1599),
   [`identification.tsx:1636,1649`](../../herbarium_digitisation/resources/js/pages/user/identification.tsx#L1636))
   — functional, but inconsistent with the rest of the page's inline error UI
   (`serviceError`/`jobErrorMessage` state elsewhere on the same page).
7. **Two of this page's own endpoints have a dead, unauthenticated shadow
   registration — verified harmless, but worth knowing about.** `/api/species-labels`
   and `/api/species-check` (plus `/api/geoname-lookup`, used elsewhere) are each
   registered **twice**: once with no auth at all in
   [`routes/api.php:61,63`](../../herbarium_digitisation/routes/api.php#L61) (a
   leftover from before the fix `routes/web.php`'s own comment describes at
   [`routes/web.php:199-201`](../../herbarium_digitisation/routes/web.php#L199)), and
   once correctly `auth`-gated in
   [`routes/web.php:227-228`](../../herbarium_digitisation/routes/web.php#L227). These
   resolve to the *identical* `/api/...` URI (api.php routes are auto-prefixed
   `/api`), so only one definition can actually serve a request. Laravel's bootstrap
   registers `api.php` **before** `web.php`
   ([`ApplicationBuilder::buildRoutingCallback()`, lines 206-248](../../herbarium_digitisation/vendor/laravel/framework/src/Illuminate/Foundation/Configuration/ApplicationBuilder.php#L206)),
   and `RouteCollection::addToCollections()` **overwrites** same-URI entries on each
   `add()` call
   ([`RouteCollection.php:59-69`](../../herbarium_digitisation/vendor/laravel/framework/src/Illuminate/Routing/RouteCollection.php#L59))
   — so the later-registered, `auth`-gated `web.php` route wins and the `api.php`
   originals are unreachable dead code, not a live bypass. Verified by reading the
   framework source, not by an actual request.
8. **`status()` is the one endpoint on this page with no ownership check — a partial
   IDOR, narrower than the ones found elsewhere in the digitisation pipeline.**
   `identify()`, `retry()`, and `confirmIdentification()` all correctly scope by
   `IdentificationRequest::where('user_id', Auth::id())`
   ([`PredictController.php:65`](../../herbarium_digitisation/app/Http/Controllers/PredictController.php#L65),
   [114](../../herbarium_digitisation/app/Http/Controllers/PredictController.php#L114)) —
   but `status($id)`
   ([`PredictController.php:95-98`](../../herbarium_digitisation/app/Http/Controllers/PredictController.php#L95))
   is a bare `IdentificationRequest::with('predictions')->findOrFail($id)`, no
   `user_id` filter at all. Any authenticated user who guesses/increments an
   `IdentificationRequest` id can poll `GET /api/identification-status/{id}` and read
   another user's full record — predicted/corrected species, confidence scores, a
   signed `heatmap_url`, everything `toArray()` exposes. It's **read-only** (can't
   retry or confirm someone else's job, those two stay properly scoped), which is why
   this is narrower than `digitisation1.md`/`job.md`'s read-and-write IDOR on the
   digitisation pipeline, but it's the same unscoped-lookup pattern. Confirmed by
   reading the method body; not reproduced live.

## Shared chrome

Same `<AppSidebar />` as every other page — see [`dashboard.md`](dashboard.md). The
notification bell this page's job-status pushes into is the same
`lib/notificationStore` Reverb subscription described there, not page-specific.
