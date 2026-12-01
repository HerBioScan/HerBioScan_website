<?php

namespace App\Http\Controllers;

use App\Concerns\SignsS3Urls;
use App\Models\ExtractJob;
use App\Models\ExtractJobImage;
use App\Models\HerbariumSheetEdit;
use App\Models\HerbariumSheets;
use App\Models\OcrAnnotation;
use App\Models\PlantSpecies;
use App\Services\HerbariumSheetIngestionService;
use App\Support\PartialDate;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use Inertia\Inertia;
use Inertia\Response;

class AnnotationController extends Controller
{
    use SignsS3Urls;

    // Enough for the picker to page through; it shows as many as fit its width at a time.
    private const RECENT_LIMIT = 20;

    // The picker lists every species that has a sheet; this only guards against an unbounded response.
    private const SPECIES_LIMIT = 500;

    public function __construct(private readonly HerbariumSheetIngestionService $herbariumSheets) {}

    /**
     * The Editing page: a species/specimen picker, or - with ?sheet_id= - the
     * editor opened on that sheet.
     */
    public function index(Request $request): Response
    {
        $user = $request->user();
        $sheetId = $request->integer('sheet_id') ?: null;
        $imageId = $request->integer('image_id') ?: null;
        $jobId = $request->query('job_id');
        // The job's name and stage (same rule as the Jobs page) for the picker's job chip.
        $job = $jobId
            ? ExtractJob::query()->visibleTo($user)->where('external_job_id', $jobId)
                ->selectRaw('job_name, ('.DigitisationController::JOB_CATEGORY_SQL.') as stage')->first()
            : null;
        // ?select_sheet= (the plant detail page's Edit button): open the picker on that sheet's species
        // with the sheet already selected, so the user chooses metadata editing or segmentation review.
        $selectSheetId = $request->integer('select_sheet') ?: null;
        $selectSheet = $selectSheetId !== null ? HerbariumSheets::find($selectSheetId) : null;
        $selectSpecies = $selectSheet?->plant_id !== null
            ? PlantSpecies::query()->withCount(['sheets as sheets_count'])->find($selectSheet->plant_id)
            : null;

        return Inertia::render('user/annotate', [
            'openAnnotation' => match (true) {
                $sheetId !== null => $this->openOrCreateForSheet($sheetId, $user->user_id, ! $user->canViewSharedJobs()),
                $imageId !== null => $this->openOrCreateForImage($imageId, $user),
                default => null,
            },
            // Opens the picker's Pending review view on one digitisation job (the Jobs page's Open in Editing button).
            'jobId' => $jobId,
            'view' => $request->query('view') === 'pending' ? 'pending' : 'catalogue',
            'jobName' => $job?->job_name,
            'jobStage' => $job?->stage,
            'preselect' => $selectSpecies ? [
                'sheet_id' => $selectSheet->sheet_id,
                'plant_id' => $selectSpecies->plant_id,
                'scientific_name' => $selectSpecies->scientific_name,
                'sheets_count' => (int) $selectSpecies->sheets_count,
            ] : null,
        ]);
    }

    /**
     * Species that have at least one specimen sheet, for the picker.
     */
    public function species(Request $request): JsonResponse
    {
        $search = trim((string) $request->query('q', ''));

        $species = PlantSpecies::query()
            ->whereExists(fn ($q) => $q->selectRaw('1')->from('herbarium_sheets')
                ->whereColumn('herbarium_sheets.plant_id', 'plant_species.plant_id'))
            ->when($search !== '', fn ($q) => $q->whereRaw(
                'LOWER(scientific_name) LIKE ?',
                ['%'.addcslashes(mb_strtolower($search), '\\%_').'%'],
            ))
            ->withCount(['sheets as sheets_count'])
            ->orderBy('scientific_name')
            ->limit(self::SPECIES_LIMIT)
            ->get(['plant_id', 'scientific_name']);

        return response()->json($species->map(fn (PlantSpecies $plant) => [
            'plant_id' => $plant->plant_id,
            'scientific_name' => $plant->scientific_name,
            'sheets_count' => (int) $plant->sheets_count,
        ])->values());
    }

    /**
     * One species' specimen sheets, each with the segmentation review link
     * when the sheet has segmentation data and the user may open its job.
     */
    public function speciesSheets(Request $request, int $plant): JsonResponse
    {
        $sheets = HerbariumSheets::query()
            ->where('plant_id', $plant)
            ->with(['sourceImage.job', 'lastAnnotatedBy:user_id,name'])
            ->orderByDesc('created_at')
            ->orderByDesc('sheet_id')
            ->get();

        return response()->json($sheets->map(fn (HerbariumSheets $sheet) => $this->sheetPayload($sheet, $request->user()))->values());
    }

    /**
     * Every accepted sheet of one digitisation job, saved or not. 404 when the user cannot see that job.
     */
    public function jobSheets(Request $request, string $externalJobId): JsonResponse
    {
        $job = ExtractJob::query()
            ->visibleTo($request->user())
            ->where('external_job_id', $externalJobId)
            ->firstOrFail();

        return $this->reviewItems(ExtractJobImage::query()->where('job_id', $job->job_id), $request->user());
    }

    /**
     * Every accepted sheet of the jobs that are still In review (same stage rule as the Jobs page), saved
     * or not, for the picker's "Pending review" view. Only jobs the user may see.
     */
    public function pendingSheets(Request $request): JsonResponse
    {
        $user = $request->user();

        return $this->reviewItems(ExtractJobImage::query()
            ->whereHas('job', fn ($q) => $q->visibleTo($user)
                ->whereRaw('('.DigitisationController::JOB_CATEGORY_SQL.") = 'in_review'")), $user);
    }

    /**
     * One item per accepted image: its saved sheet's details, or a "not saved" stub. Segmentation review
     * is per image, so it is offered either way.
     */
    private function reviewItems($images, $user): JsonResponse
    {
        $items = $images
            ->where('accepted_for_submission', true)
            ->with(['job', 'herbariumSheet.lastAnnotatedBy:user_id,name'])
            ->orderByDesc('job_id')
            ->orderBy('image_id')
            ->get()
            ->map(function (ExtractJobImage $image) use ($user) {
                $sheet = $image->herbariumSheet;

                return $sheet
                    ? $this->sheetPayload($sheet->setRelation('sourceImage', $image), $user)
                    : $this->unsavedPayload($image, $user);
            });

        return response()->json($items->values());
    }

    /**
     * The picker's "recently added" (newest sheets) and "recently edited"
     * (last saved through the editor) shortcuts.
     */
    public function recent(Request $request): JsonResponse
    {
        $user = $request->user();
        $base = fn () => HerbariumSheets::query()->with(['sourceImage.job', 'lastAnnotatedBy:user_id,name'])->limit(self::RECENT_LIMIT);

        return response()->json([
            'added' => $base()->orderByDesc('created_at')->orderByDesc('sheet_id')->get()
                ->map(fn (HerbariumSheets $sheet) => $this->sheetPayload($sheet, $user))->values(),
            'edited' => $base()->whereNotNull('last_annotated_at')->orderByDesc('last_annotated_at')->get()
                ->map(fn (HerbariumSheets $sheet) => $this->sheetPayload($sheet, $user))->values(),
        ]);
    }

    private function sheetPayload(HerbariumSheets $sheet, $user): array
    {
        $image = $sheet->sourceImage;
        $job = $image?->job;
        $reviewable = $image?->components_imported_at !== null && $job?->isViewableBy($user);

        return [
            'sheet_id' => $sheet->sheet_id,
            'saved' => true,
            'image_id' => $image?->image_id,
            'job_id' => $job?->external_job_id,
            'job_name' => $job?->job_name,
            'scientific_name' => $sheet->scientific_name,
            'genus' => $sheet->genus,
            'collector_name' => $sheet->collector_name,
            'locality' => $sheet->locality,
            'country' => $sheet->country,
            'collection_date' => $sheet->collection_date?->toIso8601String(),
            'created_at' => $sheet->created_at?->toIso8601String(),
            'last_annotated_at' => $sheet->last_annotated_at?->toIso8601String(),
            'last_annotated_by_name' => $sheet->lastAnnotatedBy?->name,
            // Same fallback as the editor: no generated thumbnail -> the sheet's full image.
            'thumbnail_url' => ($thumb = $sheet->sheet_thumbnail_path ?? $sheet->sheet_original_path ?? $sheet->sheet_image_path)
                ? $this->signedUrl($thumb)
                : null,
            'segmentation_url' => $reviewable
                ? route('segmentation.review', ['externalJobId' => $job->external_job_id, 'image' => $image->image_id])
                : null,
        ];
    }

    /**
     * An accepted image whose metadata has not been saved to the catalogue yet.
     */
    private function unsavedPayload(ExtractJobImage $image, $user): array
    {
        $job = $image->job;
        $reviewable = $image->components_imported_at !== null && $job?->isViewableBy($user);

        return [
            'sheet_id' => null,
            'saved' => false,
            'image_id' => $image->image_id,
            'job_id' => $job?->external_job_id,
            'job_name' => $job?->job_name,
            'filename' => $image->original_filename,
            'scientific_name' => null,
            'genus' => null,
            'collector_name' => null,
            'locality' => null,
            'country' => null,
            'collection_date' => null,
            'created_at' => null,
            'last_annotated_at' => null,
            'last_annotated_by_name' => null,
            'thumbnail_url' => $image->thumbnail_path
                ? $this->signedUrl($image->thumbnail_path)
                : null,
            'segmentation_url' => $reviewable
                ? route('segmentation.review', ['externalJobId' => $job->external_job_id, 'image' => $image->image_id])
                : null,
        ];
    }

    /**
     * Find the existing annotation tied to this herbarium sheet, or create a
     * fresh draft pre-filled from the sheet's current data and (if linked) the
     * source image's raw OCR text — so opening "edit" on a specimen always
     * lands straight in the editor instead of an empty form.
     */
    private function openOrCreateForSheet(int $sheetId, int $userId, bool $ownOnly = false): ?array
    {
        $sheet = HerbariumSheets::with('sourceImage')->find($sheetId);

        if (! $sheet) {
            return null;
        }

        $annotation = OcrAnnotation::where('herbarium_sheet_id', $sheetId)
            ->when($ownOnly, fn ($q) => $q->where('annotator_id', $userId))
            ->latest()
            ->first();

        if (! $annotation) {
            $annotation = OcrAnnotation::create([
                'herbarium_sheet_id' => $sheetId,
                'status' => 'draft',
                'raw_ocr_text' => $sheet->sourceImage?->ocr_text ?? '',
                'source_filename' => $sheet->sourceImage?->original_filename,
                'title' => $sheet->scientific_name,
                'original_image_path' => $sheet->sheet_original_path ?? $sheet->sheet_image_path,
                'annotator_id' => $userId,
                'edited_details' => [
                    'species' => $sheet->scientific_name ?? '',
                    'genus' => $sheet->genus ?? '',
                    'family' => $sheet->family_name ?? '',
                    'vernacular_name' => $sheet->vernacular_name ?? '',
                    'country' => $sheet->country ?? '',
                    'region' => $sheet->region ?? '',
                    'locality' => $sheet->locality ?? '',
                    'elevation' => $sheet->elevation ?? '',
                    'coordinates' => $sheet->coordinates ?? '',
                    'institution' => $sheet->institution_name ?? '',
                    'collector' => $sheet->collector_name ?? '',
                    'collection_date' => $sheet->collection_date?->format('Y-m-d') ?? '',
                ],
            ]);
        }

        return $this->toAnnotationDetail($annotation);
    }

    /**
     * Open the editor on an accepted image whose metadata is not saved to the catalogue yet: a draft
     * annotation prefilled from the image's OCR results. Saving it creates the herbarium_sheets row
     * (see syncToHerbariumSheet). 404 when the user cannot see the image's job.
     */
    private function openOrCreateForImage(int $imageId, $user): ?array
    {
        $image = ExtractJobImage::query()
            ->whereHas('job', fn ($q) => $q->visibleTo($user))
            ->with('herbariumSheet')
            ->findOrFail($imageId);

        // Saved in the meantime (or from the job details page): edit the sheet itself.
        if ($image->herbariumSheet) {
            return $this->openOrCreateForSheet($image->herbariumSheet->sheet_id, $user->user_id, ! $user->canViewSharedJobs());
        }

        $annotation = OcrAnnotation::where('source_image_id', $imageId)
            ->whereNull('herbarium_sheet_id')
            ->when(! $user->canViewSharedJobs(), fn ($q) => $q->where('annotator_id', $user->user_id))
            ->latest()
            ->first();

        if (! $annotation) {
            $details = array_intersect_key(
                app(DigitisationController::class)->extractEditableDetails(is_array($image->ocr_llm_verified) ? $image->ocr_llm_verified : []),
                array_flip(array_keys(self::SHEET_FIELD_MAP)),
            );

            $annotation = OcrAnnotation::create([
                'source_image_id' => $imageId,
                'status' => 'draft',
                'raw_ocr_text' => $image->ocr_text ?? '',
                'source_filename' => $image->original_filename,
                'title' => $details['species'] ?? null,
                // Same pointer rule as HerbariumSheetIngestionService::publishFromImage.
                'original_image_path' => $image->corrected_path ?? $image->thumbnail_path,
                'annotator_id' => $user->user_id,
                'edited_details' => $details,
            ]);
        }

        return $this->toAnnotationDetail($annotation);
    }

    /**
     * Return the full record (raw text, fields, image URLs) for editing.
     */
    public function show(Request $request, OcrAnnotation $annotation): JsonResponse
    {
        $this->authorizeOwner($request, $annotation);

        return response()->json($this->toAnnotationDetail($annotation));
    }

    /**
     * The shape the frontend editor loads from, shared by show() (fetched by
     * id from the annotations list) and openOrCreateForSheet() (handed over
     * as an Inertia prop so a specimen deep-link opens straight in the editor).
     */
    private function toAnnotationDetail(OcrAnnotation $annotation): array
    {
        return [
            'status' => $annotation->status,
            'id' => $annotation->annotation_id,
            'herbariumSheetId' => $annotation->herbarium_sheet_id,
            'sourceImageId' => $annotation->source_image_id,
            'sourceFilename' => $annotation->source_filename,
            'title' => $annotation->title,
            'rawOcrText' => $annotation->raw_ocr_text,
            'editedDetails' => $annotation->edited_details ?? [],
            'originalImageUrl' => $annotation->original_image_path
                ? $this->signedUrl($annotation->original_image_path)
                : null,
            'concatImageUrl' => $annotation->concat_image_path
                ? $this->signedUrl($annotation->concat_image_path)
                : null,
        ];
    }

    /**
     * Save a new manual annotation.
     */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'raw_ocr_text' => ['required', 'string'],
            'source_filename' => ['nullable', 'string', 'max:255'],
            'title' => ['nullable', 'string', 'max:255'],
            'edited_details' => ['required', 'array'],
            'original_image' => ['nullable', 'image', 'max:51200'],
            'concat_image' => ['nullable', 'image', 'max:51200'],
        ]);

        $annotation = new OcrAnnotation([
            'raw_ocr_text' => $validated['raw_ocr_text'],
            'source_filename' => $validated['source_filename'] ?? null,
            'title' => $validated['title'] ?? null,
            'edited_details' => $this->normalizeEditableDetails($validated['edited_details']),
            'annotator_id' => $request->user()->user_id,
        ]);

        $uploadFailed = false;

        if ($request->hasFile('original_image')) {
            $path = $this->storeUploadedImage($request->file('original_image'), 'annotation-originals');
            $uploadFailed = $uploadFailed || $path === null;
            $annotation->original_image_path = $path;
        }

        if ($request->hasFile('concat_image')) {
            $path = $this->storeUploadedImage($request->file('concat_image'), 'annotation-concats');
            $uploadFailed = $uploadFailed || $path === null;
            $annotation->concat_image_path = $path;
        }

        $annotation->save();

        return response()->json([
            'message' => $uploadFailed
                ? 'Annotation saved, but one or more images failed to upload to storage.'
                : 'Annotation saved.',
            'id' => $annotation->annotation_id,
        ]);
    }

    /**
     * Store an uploaded image and return its path, or null if the storage
     * write failed (e.g. the object storage backend rejected/dropped it) —
     * never let a failed write persist a falsy value into a path column.
     */
    private function storeUploadedImage(UploadedFile $file, string $folder): ?string
    {
        $path = $file->store($folder, 's3');

        return is_string($path) && $path !== '' ? $path : null;
    }

    /**
     * Update an existing manual annotation.
     */
    public function update(Request $request, OcrAnnotation $annotation): JsonResponse
    {
        $validated = $request->validate([
            'raw_ocr_text' => ['required', 'string'],
            'source_filename' => ['nullable', 'string', 'max:255'],
            'title' => ['nullable', 'string', 'max:255'],
            'edited_details' => ['required', 'array'],
            'original_image' => ['nullable', 'image', 'max:51200'],
            'concat_image' => ['nullable', 'image', 'max:51200'],
            'remove_original_image' => ['nullable', 'boolean'],
            'remove_concat_image' => ['nullable', 'boolean'],
            'status' => ['nullable', 'in:draft,saved'],
        ]);

        $this->authorizeOwner($request, $annotation);

        if (isset($validated['status'])) {
            $annotation->status = $validated['status'];
        }

        $annotation->raw_ocr_text = $validated['raw_ocr_text'];
        $annotation->source_filename = $validated['source_filename'] ?? null;
        $annotation->title = $validated['title'] ?? null;
        $annotation->edited_details = $this->normalizeEditableDetails($validated['edited_details']);

        $uploadFailed = false;

        if ($request->hasFile('original_image')) {
            $path = $this->storeUploadedImage($request->file('original_image'), 'annotation-originals');
            if ($path !== null) {
                if ($annotation->original_image_path) {
                    Storage::disk('s3')->delete($annotation->original_image_path);
                }
                $annotation->original_image_path = $path;
            } else {
                $uploadFailed = true;
            }
        } elseif ($request->boolean('remove_original_image')) {
            if ($annotation->original_image_path) {
                Storage::disk('s3')->delete($annotation->original_image_path);
            }
            $annotation->original_image_path = null;
        }

        if ($request->hasFile('concat_image')) {
            $path = $this->storeUploadedImage($request->file('concat_image'), 'annotation-concats');
            if ($path !== null) {
                if ($annotation->concat_image_path) {
                    Storage::disk('s3')->delete($annotation->concat_image_path);
                }
                $annotation->concat_image_path = $path;
            } else {
                $uploadFailed = true;
            }
        } elseif ($request->boolean('remove_concat_image')) {
            if ($annotation->concat_image_path) {
                Storage::disk('s3')->delete($annotation->concat_image_path);
            }
            $annotation->concat_image_path = null;
        }

        $annotation->save();

        $synced = $this->syncToHerbariumSheet($annotation, $request->user()->user_id);

        return response()->json([
            'message' => $uploadFailed
                ? 'Annotation updated, but one or more images failed to upload to storage.'
                : 'Annotation updated.',
            'herbarium_sheet_id' => $synced['sheet_id'],
            'sheet_warning' => $synced['warning'],
        ]);
    }

    /**
     * Canonical annotation field -> herbarium_sheets column. Every field maps
     * to a real column (genus/region/elevation/coordinates added specifically
     * for this; institution already had a free-text institution_name column
     * from an earlier migration).
     */
    private const SHEET_FIELD_MAP = [
        'species' => 'scientific_name',
        'genus' => 'genus',
        'family' => 'family_name',
        'vernacular_name' => 'vernacular_name',
        'country' => 'country',
        'region' => 'region',
        'locality' => 'locality',
        'elevation' => 'elevation',
        'coordinates' => 'coordinates',
        'institution' => 'institution_name',
        'collector' => 'collector_name',
        'collection_date' => 'collection_date',
    ];

    /**
     * Push the annotator's corrections onto the live herbarium_sheets record
     * - but only once the annotation is marked "saved", so in-progress drafts
     * never leave the sheet half-corrected. A blank field is left untouched
     * rather than clearing existing sheet data (the annotator may simply not
     * have filled in every field).
     */
    private function syncToHerbariumSheet(OcrAnnotation $annotation, ?int $editedBy): array
    {
        $none = ['sheet_id' => null, 'warning' => null];
        $warning = null;

        // A draft opened on an unsaved image: saving it creates the catalogue row first (the same publish
        // the job details page does), then the corrections below are applied on top like any other sheet.
        if ($annotation->herbarium_sheet_id === null && $annotation->source_image_id !== null && $annotation->status === 'saved') {
            $image = $annotation->sourceImage;
            if ($image === null) {
                return $none;
            }

            $details = $annotation->edited_details ?? [];
            $published = $this->herbariumSheets->publishFromImage($image, $details);
            $warning = $published['warning'];

            // Keep the job details page showing the same values.
            $verified = is_array($image->ocr_llm_verified) ? $image->ocr_llm_verified : [];
            $verified['edited_details'] = $details;
            $image->update(['ocr_llm_verified' => $verified]);

            // Saved through the editor, so it counts as edited by this user even if nothing differs from the OCR.
            $published['sheet']?->update(['last_annotated_at' => now(), 'last_annotated_by' => $editedBy]);

            $annotation->herbarium_sheet_id = $published['sheet']?->sheet_id;
            $annotation->save();
        }

        if ($annotation->herbarium_sheet_id === null || $annotation->status !== 'saved') {
            return $none;
        }

        $sheet = HerbariumSheets::find($annotation->herbarium_sheet_id);

        if ($sheet) {
            $details = $annotation->edited_details ?? [];
            $updates = [];

            foreach (self::SHEET_FIELD_MAP as $annotationKey => $sheetColumn) {
                $value = trim((string) ($details[$annotationKey] ?? ''));
                if ($value !== '') {
                    $updates[$sheetColumn] = $value;
                }
            }

            // The species picker (SpeciesPicker.tsx) only ever commits an
            // existing catalog row, carrying its id alongside the display
            // text in edited_details.species_plant_id. Without this, this
            // branch only ever wrote scientific_name as plain text - a
            // re-identification here never updated plant_id, so the sheet
            // kept showing up grouped under its OLD species on the species
            // page while displaying the NEW name on its own detail view.
            $rawPlantId = trim((string) ($details['species_plant_id'] ?? ''));
            if ($rawPlantId !== '' && ctype_digit($rawPlantId)) {
                $species = PlantSpecies::find((int) $rawPlantId);
                if ($species) {
                    $updates['plant_id'] = $species->plant_id;
                    $updates['scientific_name'] = $species->scientific_name;
                }
            }

            // SHEET_FIELD_MAP only ever writes the raw "coordinates" text
            // column - MapController's pin placement reads latitude/
            // longitude instead (see HerbariumSheetIngestionService::
            // publishFromImage, which already does this parse on first
            // publish). Without this, re-editing coordinates here updates
            // the text shown on the sheet's own detail view but never moves
            // its pin on /map - the bug this was chasing.
            if (isset($updates['coordinates'])) {
                [$parsedLat, $parsedLng] = $this->herbariumSheets->parseCoordinates($updates['coordinates']);
                if ($parsedLat !== null && $parsedLng !== null) {
                    $updates['latitude'] = $parsedLat;
                    $updates['longitude'] = $parsedLng;
                }
            }

            if (isset($updates['collection_date'])) {
                // The picker only ever writes "YYYY", "YYYY-MM" or
                // "YYYY-MM-DD" - PartialDate parses those strictly so a
                // reduced value is padded with a fixed placeholder day/month
                // rather than Carbon::parse()/strtotime()'s default of
                // silently filling it in with TODAY's, which would make this
                // non-reproducible (same input, different stored date
                // depending on when it happened to be saved).
                $parsedDate = PartialDate::parse($updates['collection_date']);
                if ($parsedDate === null) {
                    // Not parseable at all - drop it rather than let the
                    // model's datetime cast throw.
                    unset($updates['collection_date']);
                } else {
                    $updates['collection_date'] = $parsedDate->date;
                    $updates['collection_date_precision'] = $parsedDate->precision;
                }
            }

            // Diff against what's there now, before applying anything - an
            // unchanged field (annotator left it matching the original) isn't
            // a real edit and shouldn't clutter the history with a no-op row.
            $changes = [];
            foreach ($updates as $column => $newValue) {
                // Written to the sheet (below) but not logged on their own -
                // plant_id has no history label and only ever changes
                // alongside scientific_name, which already is logged;
                // latitude/longitude are derived from coordinates, which
                // already is logged too.
                if (in_array($column, ['plant_id', 'latitude', 'longitude'], true)) {
                    continue;
                }

                $oldValue = $sheet->getAttribute($column);
                $oldValue = $oldValue instanceof \DateTimeInterface
                    ? Carbon::instance($oldValue)->toDateString()
                    : $oldValue;
                $comparableNewValue = $newValue instanceof \DateTimeInterface
                    ? Carbon::instance($newValue)->toDateString()
                    : $newValue;

                // A row saved before collection_date_precision existed has it
                // null, which (per that column's own migration) means "assume
                // day" - the same precision re-saving an untouched full date
                // always resolves to. Without this, every first edit of a
                // legacy sheet logs a no-op "day" change purely from
                // backfilling that metadata.
                if ($column === 'collection_date_precision') {
                    $oldValue ??= PartialDate::PRECISION_DAY;
                }

                if ((string) $oldValue !== (string) $comparableNewValue) {
                    $changes[$column] = ['old' => $oldValue, 'new' => $comparableNewValue];
                }
            }

            if ($changes !== []) {
                $sheet->update([
                    ...$updates,
                    'last_annotated_at' => now(),
                    'last_annotated_by' => $editedBy,
                ]);

                HerbariumSheetEdit::create([
                    'sheet_id' => $sheet->sheet_id,
                    'edited_by' => $editedBy,
                    'changes' => $changes,
                    'edited_at' => now(),
                ]);

                HerbariumSheets::forgetMapCache();
            }
        }

        // This annotation was only ever a staging area for editing the sheet
        // - now that it's synced, herbarium_sheets is the single source of
        // truth. Keeping a frozen "saved" copy around would let the two drift
        // out of sync the next time the sheet is edited elsewhere, so it's
        // deleted rather than kept like a normal (non-sheet-linked) annotation.
        //
        // openOrCreateForSheet() prefills a fresh draft's original_image_path
        // with the SAME storage path as the sheet's own image (it's a pointer,
        // not a copy) so the editor has something to show. Deleting that path
        // here would delete the sheet's live image out from under it - only
        // delete when the annotation's image path genuinely differs from what
        // the sheet is still pointing at (a real replacement upload).
        $sheetImagePaths = $sheet
            ? array_filter([$sheet->sheet_original_path, $sheet->sheet_image_path, $sheet->sheet_thumbnail_path, $sheet->sheet_uncorrected_path])
            : [];

        if ($annotation->original_image_path && ! in_array($annotation->original_image_path, $sheetImagePaths, true)) {
            Storage::disk('s3')->delete($annotation->original_image_path);
        }
        if ($annotation->concat_image_path && ! in_array($annotation->concat_image_path, $sheetImagePaths, true)) {
            Storage::disk('s3')->delete($annotation->concat_image_path);
        }
        $sheetId = $annotation->herbarium_sheet_id;
        $annotation->delete();

        return ['sheet_id' => $sheetId, 'warning' => $warning];
    }

    /**
     * Annotations are open to everyone who can view shared work; everyone else
     * (junior botanists) is limited to their own.
     */
    private function authorizeOwner(Request $request, OcrAnnotation $annotation): void
    {
        $user = $request->user();

        abort_unless(
            $user->canViewSharedJobs() || $annotation->annotator_id === $user->user_id,
            403,
            'This annotation belongs to another user.',
        );
    }

    private function normalizeEditableDetails(array $input): array
    {
        $normalized = [];

        foreach ($input as $key => $value) {
            if (! is_string($key)) {
                continue;
            }

            $safeKey = trim($key);
            if ($safeKey === '') {
                continue;
            }

            $normalized[$safeKey] = is_scalar($value) ? trim((string) $value) : '';
        }

        return $normalized;
    }
}
