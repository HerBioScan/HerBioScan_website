<?php

namespace App\Http\Controllers;

use App\Models\AnnotationBatch;
use App\Models\OcrAnnotation;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use ZipArchive;

class AnnotationController extends Controller
{
    private const FIELD_KEYS = [
        'species', 'genus', 'family', 'country', 'region', 'locality',
        'elevation', 'coordinates', 'institution', 'collector', 'collection_date',
    ];

    /**
     * Show the manual annotation workspace and the list of past annotations.
     */
    public function index(Request $request): Response
    {
        $annotations = OcrAnnotation::query()
            ->with('annotator:user_id,name')
            ->where('status', 'done')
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

        return Inertia::render('user/annotate', [
            'annotations' => $annotations,
            'batches'     => AnnotationBatch::summariesFor($request->user()->user_id),
        ]);
    }

    /**
     * Return the full record (raw text, fields, image URLs) for editing.
     */
    public function show(Request $request, OcrAnnotation $annotation): JsonResponse
    {
        $this->authorizeBatchOwner($request, $annotation);

        return response()->json([
            'status'          => $annotation->status,
            'id'              => $annotation->annotation_id,
            'sourceFilename'  => $annotation->source_filename,
            'title'           => $annotation->title,
            'rawOcrText'      => $annotation->raw_ocr_text,
            'editedDetails'   => $annotation->edited_details ?? [],
            'originalImageUrl'=> $annotation->original_image_path
                ? Storage::disk('s3')->temporaryUrl($annotation->original_image_path, now()->addMinutes(15))
                : null,
            'concatImageUrl'  => $annotation->concat_image_path
                ? Storage::disk('s3')->temporaryUrl($annotation->concat_image_path, now()->addMinutes(15))
                : null,
        ]);
    }

    /**
     * Download every saved annotation as a zip: one top-level "batch" folder
     * for this export, containing one subfolder per annotation (mirroring
     * the digitisation_pipeline batch layout — raw_ocr.txt + raw_ocr_cleaned.txt
     * + concat.jpg/original.jpg alongside a labels.json), built fresh on each
     * request and deleted from local disk immediately after it's sent.
     */
    public function export(): BinaryFileResponse
    {
        $annotations = OcrAnnotation::query()
            ->with('annotator:user_id,name')
            ->where('status', 'done')
            ->orderBy('annotation_id')
            ->get();

        $tmpDir = storage_path('app/tmp');
        if (!is_dir($tmpDir)) {
            mkdir($tmpDir, 0755, true);
        }

        $timestamp = now()->format('Ymd-His');
        $sessionFolder = 'annotations-export-' . $timestamp;
        $zipPath = $tmpDir . '/ocr-annotations-' . $timestamp . '-' . Str::random(8) . '.zip';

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

        return response()
            ->download($zipPath, 'ocr-annotations-' . $timestamp . '.zip')
            ->deleteFileAfterSend(true);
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

        if ($base) {
            $safe = trim(preg_replace('/[^A-Za-z0-9_\-\/]+/', '_', $base), '/');
            $safe = str_replace('../', '', $safe);

            if ($safe !== '') {
                return $safe;
            }
        }

        return 'annotation-' . $annotation->annotation_id;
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
            'original_image'  => ['nullable', 'image', 'max:10240'],
            'concat_image'    => ['nullable', 'image', 'max:10240'],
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
            'original_image'        => ['nullable', 'image', 'max:10240'],
            'concat_image'          => ['nullable', 'image', 'max:10240'],
            'remove_original_image' => ['nullable', 'boolean'],
            'remove_concat_image'   => ['nullable', 'boolean'],
            'status'                => ['nullable', 'in:draft,done'],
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

        return response()->json([
            'message' => $uploadFailed
                ? 'Annotation updated, but one or more images failed to upload to storage.'
                : 'Annotation updated.',
        ]);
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
     * owner; standalone annotations stay open to everyone as before.
     */
    private function authorizeBatchOwner(Request $request, OcrAnnotation $annotation): void
    {
        if ($annotation->batch_id === null) {
            return;
        }

        abort_unless(
            $annotation->batch?->owner_id === $request->user()->user_id,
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
