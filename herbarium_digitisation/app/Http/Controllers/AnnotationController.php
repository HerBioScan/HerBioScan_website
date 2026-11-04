<?php

namespace App\Http\Controllers;

use App\Models\AnnotationBatch;
use App\Models\HerbariumSheetEdit;
use App\Models\HerbariumSheets;
use App\Models\OcrAnnotation;
use App\Support\PartialDate;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use ZipArchive;

class AnnotationController extends Controller
{
    private const FIELD_KEYS = [
        'species', 'genus', 'family', 'vernacular_name', 'country', 'region', 'locality',
        'elevation', 'coordinates', 'institution', 'collector', 'collection_date',
    ];

    /**
     * Show the manual annotation workspace and the list of past annotations.
     */
    public function index(Request $request): Response
    {
        $user = $request->user();

        $annotations = OcrAnnotation::query()
            ->with('annotator:user_id,name')
            ->where('status', 'saved')
            ->when(! $user->canViewSharedJobs(), fn ($q) => $q->where('annotator_id', $user->user_id))
            ->latest()
            ->get()
            ->map(fn (OcrAnnotation $annotation) => [
                'id'              => $annotation->annotation_id,
                'sourceFilename'  => $annotation->source_filename,
                'title'           => $annotation->title,
                'annotatorName'   => $annotation->annotator?->name,
                'hasOriginalImage'=> !empty($annotation->original_image_path),
                'hasConcatImage'  => !empty($annotation->concat_image_path),
                'createdAt'       => $annotation->created_at?->format('d/m/Y H:i'),
            ]);

        $sheetId = $request->integer('sheet_id') ?: null;

        return Inertia::render('user/annotate', [
            'annotations' => $annotations,
            'batches'     => AnnotationBatch::summariesFor($request->user()->user_id),
            'openAnnotation' => $sheetId
                ? $this->openOrCreateForSheet($sheetId, $user->user_id, ! $user->canViewSharedJobs())
                : null,
        ]);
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

        if (!$sheet) {
            return null;
        }

        $annotation = OcrAnnotation::where('herbarium_sheet_id', $sheetId)
            ->when($ownOnly, fn ($q) => $q->where('annotator_id', $userId))
            ->latest()
            ->first();

        if (!$annotation) {
            $annotation = OcrAnnotation::create([
                'herbarium_sheet_id'  => $sheetId,
                'status'              => 'draft',
                'raw_ocr_text'        => $sheet->sourceImage?->ocr_text ?? '',
                'source_filename'     => $sheet->sourceImage?->original_filename,
                'title'               => $sheet->scientific_name,
                'original_image_path' => $sheet->sheet_original_path ?? $sheet->sheet_image_path,
                'annotator_id'        => $userId,
                'edited_details'      => [
                    'species'         => $sheet->scientific_name ?? '',
                    'genus'           => $sheet->genus ?? '',
                    'family'          => $sheet->family_name ?? '',
                    'vernacular_name' => $sheet->vernacular_name ?? '',
                    'country'         => $sheet->country ?? '',
                    'region'          => $sheet->region ?? '',
                    'locality'        => $sheet->locality ?? '',
                    'elevation'       => $sheet->elevation ?? '',
                    'coordinates'     => $sheet->coordinates ?? '',
                    'institution'     => $sheet->institution_name ?? '',
                    'collector'       => $sheet->collector_name ?? '',
                    'collection_date' => $sheet->collection_date?->format('Y-m-d') ?? '',
                ],
            ]);
        }

        return $this->toAnnotationDetail($annotation);
    }

    /**
     * Return the full record (raw text, fields, image URLs) for editing.
     */
    public function show(Request $request, OcrAnnotation $annotation): JsonResponse
    {
        $this->authorizeBatchOwner($request, $annotation);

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
            'status'            => $annotation->status,
            'id'                => $annotation->annotation_id,
            'herbariumSheetId'  => $annotation->herbarium_sheet_id,
            'sourceFilename'    => $annotation->source_filename,
            'title'             => $annotation->title,
            'rawOcrText'        => $annotation->raw_ocr_text,
            'editedDetails'     => $annotation->edited_details ?? [],
            'originalImageUrl'  => $annotation->original_image_path
                ? Storage::disk('s3')->temporaryUrl($annotation->original_image_path, now()->addMinutes(15))
                : null,
            'concatImageUrl'    => $annotation->concat_image_path
                ? Storage::disk('s3')->temporaryUrl($annotation->concat_image_path, now()->addMinutes(15))
                : null,
        ];
    }

    /**
     * Download every saved annotation as a zip: one top-level "batch" folder
     * for this export, containing one subfolder per annotation (mirroring
     * the digitisation_pipeline batch layout — raw_ocr.txt + raw_ocr_cleaned.txt
     * + concat.jpg/original.jpg alongside a labels.json), built fresh on each
     * request and deleted from local disk immediately after it's sent.
     */
    public function export(Request $request): BinaryFileResponse
    {
        $user = $request->user();

        $annotations = OcrAnnotation::query()
            ->with('annotator:user_id,name')
            ->where('status', 'saved')
            ->when(! $user->canViewSharedJobs(), fn ($q) => $q->where('annotator_id', $user->user_id))
            ->orderBy('annotation_id')
            ->get();

        $timestamp = now()->format('Ymd-His');
        $zipPath = $this->buildAnnotationsZip($annotations, 'annotations-export-' . $timestamp);

        return response()
            ->download($zipPath, 'ocr-annotations-' . $timestamp . '.zip')
            ->deleteFileAfterSend(true);
    }

    /**
     * Download every "saved" annotation in one batch as a zip (same folder-per-
     * image layout as export() above, just scoped to this batch instead of
     * every annotation). Batch-owned annotations are already gated to their
     * owner everywhere else (authorizeBatchOwner()); same check here since
     * there's no OcrAnnotation instance yet to pass it.
     */
    public function exportBatch(Request $request, AnnotationBatch $batch): BinaryFileResponse
    {
        abort_unless(
            $request->user()->canViewSharedJobs() || $batch->owner_id === $request->user()->user_id,
            403,
            "This batch belongs to another user.",
        );

        $annotations = OcrAnnotation::query()
            ->with('annotator:user_id,name')
            ->where('batch_id', $batch->batch_id)
            ->where('status', 'saved')
            ->orderBy('annotation_id')
            ->get();

        $sessionFolder = 'batch-' . $batch->batch_id . '-' . $this->sanitizeFolderSegment($batch->name);
        $zipPath = $this->buildAnnotationsZip($annotations, $sessionFolder);

        return response()
            ->download($zipPath, 'annotation-batch-' . $batch->batch_id . '.zip')
            ->deleteFileAfterSend(true);
    }

    /**
     * Shared zip-building logic for export() and exportBatch(): one folder per
     * annotation (raw_ocr.txt + raw_ocr_cleaned.txt + labels.json + whatever
     * images it has) under the given session folder. Returns the zip's path
     * in storage/app/tmp — caller is responsible for streaming + deleting it.
     */
    private function buildAnnotationsZip(\Illuminate\Support\Collection $annotations, string $sessionFolder): string
    {
        $tmpDir = storage_path('app/tmp');
        if (!is_dir($tmpDir)) {
            mkdir($tmpDir, 0755, true);
        }

        $zipPath = $tmpDir . '/' . $sessionFolder . '-' . Str::random(8) . '.zip';

        $zip = new ZipArchive();
        $zip->open($zipPath, ZipArchive::CREATE | ZipArchive::OVERWRITE);

        foreach ($annotations as $annotation) {
            $folder = $sessionFolder . '/' . $this->annotationZipFolder($annotation);

            $zip->addFromString("{$folder}/raw_ocr.txt", $annotation->raw_ocr_text);
            $zip->addFromString("{$folder}/raw_ocr_cleaned.txt", $annotation->raw_ocr_text);
            $zip->addFromString(
                "{$folder}/labels.json",
                json_encode([
                    'metadata'         => $this->toTrainingRecord($annotation)['metadata'],
                    'edited_details'   => $annotation->edited_details ?? [],
                    'field_validation' => $this->toFieldValidation($annotation->edited_details ?? []),
                ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES),
            );

            $this->addStoredImageToZip($zip, $folder, 'original', $annotation->original_image_path);
            $this->addStoredImageToZip($zip, $folder, 'concat', $annotation->concat_image_path);
        }

        $zip->close();

        return $zipPath;
    }

    /**
     * Folder name for one annotation inside the export zip — reuses the
     * original batch source path (e.g. "3961887302/c4625fad...") when
     * present, so the export mirrors the folder layout it was imported
     * from; falls back to the annotation id for pasted/typed entries.
     */
    private function annotationZipFolder(OcrAnnotation $annotation): string
    {
        $base = $annotation->source_filename ?: $annotation->title;

        return $base ? $this->sanitizeFolderSegment($base, 'annotation-' . $annotation->annotation_id)
            : 'annotation-' . $annotation->annotation_id;
    }

    /**
     * Strip anything that isn't safe as a zip folder segment (shared by the
     * per-annotation folder naming above and exportBatch()'s session folder).
     */
    private function sanitizeFolderSegment(string $value, string $fallback = 'untitled'): string
    {
        $safe = trim(preg_replace('/[^A-Za-z0-9_\-\/]+/', '_', $value), '/');
        $safe = str_replace('../', '', $safe);

        return $safe !== '' ? $safe : $fallback;
    }

    /**
     * Fetch a stored image from the s3 disk and add it to the zip under
     * {folder}/{baseName}.{ext} — skips silently if the path is unset or
     * the object can't be read (storage outage shouldn't fail the export).
     */
    private function addStoredImageToZip(ZipArchive $zip, string $folder, string $baseName, ?string $storagePath): void
    {
        if (!$storagePath) {
            return;
        }

        try {
            $contents = Storage::disk('s3')->get($storagePath);
            if ($contents === null) {
                return;
            }
        } catch (\Throwable $e) {
            return;
        }

        $extension = pathinfo($storagePath, PATHINFO_EXTENSION) ?: 'jpg';
        $zip->addFromString("{$folder}/{$baseName}.{$extension}", $contents);
    }

    /**
     * Download a single annotation as a JSON file.
     */
    public function exportOne(Request $request, OcrAnnotation $annotation): JsonResponse
    {
        $this->authorizeBatchOwner($request, $annotation);
        $annotation->loadMissing('annotator:user_id,name');

        return response()->json(
            $this->toTrainingRecord($annotation),
            200,
            ['Content-Disposition' => 'attachment; filename="annotation-' . $annotation->annotation_id . '.json"'],
            JSON_PRETTY_PRINT,
        );
    }

    /**
     * The training-data shape: raw text + labeled fields kept separate from
     * provenance/metadata, so the pair can be used as-is for fine-tuning
     * while metadata stays available for traceability.
     */
    private function toTrainingRecord(OcrAnnotation $annotation): array
    {
        return [
            'metadata' => [
                'id'              => $annotation->annotation_id,
                'title'           => $annotation->title,
                'source_filename' => $annotation->source_filename,
                'annotator'       => $annotation->annotator?->name,
                'created_at'      => $annotation->created_at?->toIso8601String(),
                'updated_at'      => $annotation->updated_at?->toIso8601String(),
            ],
            'raw_text'         => preg_split('/\r\n|\r|\n/', $annotation->raw_ocr_text),
            'edited_details'   => $annotation->edited_details ?? [],
            'field_validation' => $this->toFieldValidation($annotation->edited_details ?? []),
        ];
    }

    /**
     * Every canonical field always appears: "suggestion" is the annotator's
     * value, "app_annotated" is whether they filled it in.
     */
    private function toFieldValidation(array $details): array
    {
        $validation = [];

        foreach (self::FIELD_KEYS as $key) {
            $value = trim((string) ($details[$key] ?? ''));
            $validation[$key] = [
                'suggestion'    => $value,
                'app_annotated' => $value !== '',
            ];
        }

        return $validation;
    }

    /**
     * Save a new manual annotation.
     */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'raw_ocr_text'    => ['required', 'string'],
            'source_filename' => ['nullable', 'string', 'max:255'],
            'title'           => ['nullable', 'string', 'max:255'],
            'edited_details'  => ['required', 'array'],
            'original_image'  => ['nullable', 'image', 'max:51200'],
            'concat_image'    => ['nullable', 'image', 'max:51200'],
        ]);

        $annotation = new OcrAnnotation([
            'raw_ocr_text'    => $validated['raw_ocr_text'],
            'source_filename' => $validated['source_filename'] ?? null,
            'title'           => $validated['title'] ?? null,
            'edited_details'  => $this->normalizeEditableDetails($validated['edited_details']),
            'annotator_id'    => $request->user()->user_id,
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
            'id'      => $annotation->annotation_id,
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
            'raw_ocr_text'          => ['required', 'string'],
            'source_filename'       => ['nullable', 'string', 'max:255'],
            'title'                 => ['nullable', 'string', 'max:255'],
            'edited_details'        => ['required', 'array'],
            'original_image'        => ['nullable', 'image', 'max:51200'],
            'concat_image'          => ['nullable', 'image', 'max:51200'],
            'remove_original_image' => ['nullable', 'boolean'],
            'remove_concat_image'   => ['nullable', 'boolean'],
            'status'                => ['nullable', 'in:draft,saved'],
        ]);

        $this->authorizeBatchOwner($request, $annotation);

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

        $this->syncToHerbariumSheet($annotation, $request->user()->user_id);

        return response()->json([
            'message' => $uploadFailed
                ? 'Annotation updated, but one or more images failed to upload to storage.'
                : 'Annotation updated.',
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
    private function syncToHerbariumSheet(OcrAnnotation $annotation, ?int $editedBy): void
    {
        if ($annotation->herbarium_sheet_id === null || $annotation->status !== 'saved') {
            return;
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
                $oldValue = $sheet->getAttribute($column);
                $oldValue = $oldValue instanceof \DateTimeInterface
                    ? Carbon::instance($oldValue)->toDateString()
                    : $oldValue;
                $comparableNewValue = $newValue instanceof \DateTimeInterface
                    ? Carbon::instance($newValue)->toDateString()
                    : $newValue;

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

        if ($annotation->original_image_path && !in_array($annotation->original_image_path, $sheetImagePaths, true)) {
            Storage::disk('s3')->delete($annotation->original_image_path);
        }
        if ($annotation->concat_image_path && !in_array($annotation->concat_image_path, $sheetImagePaths, true)) {
            Storage::disk('s3')->delete($annotation->concat_image_path);
        }
        $annotation->delete();
    }

    /**
     * Delete a manual annotation.
     */
    public function destroy(Request $request, OcrAnnotation $annotation): JsonResponse
    {
        $this->authorizeBatchOwner($request, $annotation);

        if ($annotation->original_image_path) {
            Storage::disk('s3')->delete($annotation->original_image_path);
        }

        if ($annotation->concat_image_path) {
            Storage::disk('s3')->delete($annotation->concat_image_path);
        }

        $annotation->delete();

        return response()->json(['message' => 'Annotation deleted.']);
    }

    /**
     * Annotations that belong to a batch can only be touched by the batch's
     * owner. Standalone annotations stay open to everyone, except for users who
     * can't view shared work (junior botanists), who are limited to their own.
     */
    private function authorizeBatchOwner(Request $request, OcrAnnotation $annotation): void
    {
        if ($annotation->batch_id === null) {
            $user = $request->user();

            abort_unless(
                $user->canViewSharedJobs() || $annotation->annotator_id === $user->user_id,
                403,
                'This annotation belongs to another user.',
            );

            return;
        }

        abort_unless(
            $request->user()->canViewSharedJobs() || $annotation->batch?->owner_id === $request->user()->user_id,
            403,
            "This annotation belongs to another user's batch.",
        );
    }

    private function normalizeEditableDetails(array $input): array
    {
        $normalized = [];

        foreach ($input as $key => $value) {
            if (!is_string($key)) {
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
