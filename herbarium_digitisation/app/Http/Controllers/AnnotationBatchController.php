<?php

namespace App\Http\Controllers;

use App\Models\AnnotationBatch;
use App\Models\OcrAnnotation;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

/**
 * A batch ("job") is one uploaded folder of specimens. It is created first,
 * getting its ID up front, and every entry is then uploaded against that ID
 * as a draft annotation. Only the batch's owner may read or change it.
 */
class AnnotationBatchController extends Controller
{
    /**
     * The current user's batches with upload/annotation progress.
     */
    public function index(Request $request): JsonResponse
    {
        return response()->json([
            'batches' => AnnotationBatch::summariesFor($request->user()->canViewSharedJobs() ? null : $request->user()->user_id),
        ]);
    }

    /**
     * Create the batch record (and its ID) before any entry is uploaded.
     */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name'          => ['required', 'string', 'max:255'],
            'total_entries' => ['required', 'integer', 'min:1'],
        ]);

        $batch = AnnotationBatch::create([
            'name'          => $validated['name'],
            'total_entries' => $validated['total_entries'],
            'owner_id'      => $request->user()->user_id,
        ]);

        return response()->json(['id' => $batch->batch_id]);
    }

    /**
     * The batch's entries, for the job workspace's entry list.
     */
    public function show(Request $request, AnnotationBatch $batch): JsonResponse
    {
        $this->authorizeOwner($request, $batch);

        $entries = $batch->annotations()
            ->orderBy('source_filename')
            ->get(['annotation_id', 'source_filename', 'title', 'status', 'original_image_path', 'concat_image_path'])
            ->map(fn (OcrAnnotation $annotation) => [
                'id'             => $annotation->annotation_id,
                'sourceFilename' => $annotation->source_filename,
                'title'          => $annotation->title,
                'status'         => $annotation->status,
            ]);

        return response()->json([
            'id'      => $batch->batch_id,
            'name'    => $batch->name,
            'total'   => $batch->total_entries,
            'entries' => $entries,
        ]);
    }

    /**
     * Upload one specimen into the batch as a draft. Keyed on the folder
     * path within the batch, so re-sending an entry updates it instead of
     * duplicating it.
     */
    public function storeEntry(Request $request, AnnotationBatch $batch): JsonResponse
    {
        $this->authorizeOwner($request, $batch);

        $validated = $request->validate([
            'source_filename' => ['required', 'string', 'max:255'],
            'raw_ocr_text'    => ['nullable', 'string'],
            'edited_details'  => ['nullable', 'array'],
            'edited_details.*' => ['nullable', 'string', 'max:1000'],
            'original_image'  => ['nullable', 'image', 'max:51200'],
            'concat_image'    => ['nullable', 'image', 'max:51200'],
        ]);

        $annotation = OcrAnnotation::firstOrNew([
            'batch_id'        => $batch->batch_id,
            'source_filename' => $validated['source_filename'],
        ]);

        if (!$annotation->exists) {
            $annotation->annotator_id = $request->user()->user_id;
            $annotation->status = 'draft';

            // Prefill applies only on first upload, so re-sending an entry
            // never overwrites what the annotator has since edited.
            $annotation->edited_details = collect($validated['edited_details'] ?? [])
                ->map(fn ($value) => trim((string) $value))
                ->filter(fn ($value) => $value !== '')
                ->all();
        }

        $annotation->raw_ocr_text = $validated['raw_ocr_text'] ?? '';

        $imageFailed = false;

        foreach (['original_image' => 'annotation-originals', 'concat_image' => 'annotation-concats'] as $input => $folder) {
            if (!$request->hasFile($input)) {
                continue;
            }

            $path = $request->file($input)->store($folder, 's3');
            $column = str_replace('_image', '_image_path', $input);

            if (is_string($path) && $path !== '') {
                if ($annotation->$column) {
                    Storage::disk('s3')->delete($annotation->$column);
                }
                $annotation->$column = $path;
            } else {
                $imageFailed = true;
            }
        }

        $annotation->save();

        return response()->json([
            'id'          => $annotation->annotation_id,
            'imageFailed' => $imageFailed,
        ]);
    }

    /**
     * Delete a batch along with every entry's stored images.
     */
    public function destroy(Request $request, AnnotationBatch $batch): JsonResponse
    {
        $this->authorizeOwner($request, $batch);

        foreach ($batch->annotations as $annotation) {
            foreach ([$annotation->original_image_path, $annotation->concat_image_path] as $path) {
                if ($path) {
                    Storage::disk('s3')->delete($path);
                }
            }
        }

        $batch->delete();

        return response()->json(['message' => 'Batch deleted.']);
    }

    private function authorizeOwner(Request $request, AnnotationBatch $batch): void
    {
        abort_unless($request->user()->canViewSharedJobs() || $batch->owner_id === $request->user()->user_id, 403, 'This batch belongs to another user.');
    }
}
