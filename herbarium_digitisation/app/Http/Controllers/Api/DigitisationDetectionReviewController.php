<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ExtractJob;
use App\Models\PcdImage;
use App\Services\PcdImageStorageService;
use App\Services\UploadStorageService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;

/**
 * Receives Herbascan's raw YOLO detections for one digitisation image,
 * paused right after detection and before segmentation (Stage 2, not yet
 * implemented on the Herbascan side). Turns them into an unverified PCD
 * training candidate — a human still has to review/correct the boxes in
 * annotate.tsx (PcdAnnotationController::verify()) before they count as
 * training data or resume this image's pipeline.
 *
 * Protected by VerifyCallbackToken middleware — no session/Fortify auth.
 * Always returns 200 so Herbascan does not retry on a logical error.
 */
class DigitisationDetectionReviewController extends Controller
{
    public function store(string $jobId, string $imageId, Request $request, PcdImageStorageService $storage, UploadStorageService $uploadStorage): JsonResponse
    {
        $validated = $request->validate([
            'detections' => ['present', 'array'],
            'detections.*.class_id' => ['required', 'integer'],
            'detections.*.class_name' => ['sometimes', 'nullable', 'string'],
            'detections.*.x1' => ['required', 'numeric'],
            'detections.*.y1' => ['required', 'numeric'],
            'detections.*.x2' => ['required', 'numeric'],
            'detections.*.y2' => ['required', 'numeric'],
            'detections.*.confidence' => ['sometimes', 'nullable', 'numeric'],
        ]);

        $job = ExtractJob::where('external_job_id', $jobId)->first();

        if (!$job) {
            Log::warning('DigitisationDetectionReviewController: received detections for unknown job', ['job_id' => $jobId]);
            return response()->json(['message' => 'Job not found, callback ignored.'], 200);
        }

        $jobImage = $job->images()->where('image_id', $imageId)->first();

        if (!$jobImage) {
            Log::warning('DigitisationDetectionReviewController: received detections for unknown image', [
                'job_id' => $jobId,
                'image_id' => $imageId,
            ]);
            return response()->json(['message' => 'Image not found, callback ignored.'], 200);
        }

        $jobImage->update(['detections_payload' => $validated['detections']]);

        if (PcdImage::where('source_extract_job_image_id', $jobImage->image_id)->exists()) {
            // Already imported (retried callback) — detections are updated
            // above but the PcdImage/annotations aren't recreated.
            return response()->json(['message' => 'OK'], 200);
        }

        try {
            // HerbaScan now always detects against the original upload (see
            // HerbascanService::submitStoredImages()), so the PCD review copy
            // must match it - using the colour-corrected image here would let
            // these boxes drift from what HerbaScan actually saw.
            $contents = File::get($uploadStorage->absolutePath($jobImage->stored_path));

            $stored = $storage->storeFromBytes($contents, $jobImage->original_filename);

            $pcdImage = PcdImage::create([
                'original_filename' => $jobImage->original_filename,
                'storage_path' => $stored['storagePath'],
                'display_path' => $stored['displayPath'],
                'thumbnail_path' => $stored['thumbnailPath'],
                'width' => $stored['width'],
                'height' => $stored['height'],
                'split' => PcdImage::nextSplit(),
                'uploaded_by' => $job->user_id,
                'source' => 'digitisation',
                'source_extract_job_image_id' => $jobImage->image_id,
            ]);

            // Pre-fill unverified annotations from the raw detections — the
            // same normalized-xywh shape PcdAnnotationController::infer()
            // already produces for the assisted-labeling flow.
            foreach ($validated['detections'] as $detection) {
                $boxWidth = ($detection['x2'] - $detection['x1']) / $stored['width'];
                $boxHeight = ($detection['y2'] - $detection['y1']) / $stored['height'];

                $pcdImage->annotations()->create([
                    'class_id' => $detection['class_id'],
                    'x_center' => ($detection['x1'] / $stored['width']) + ($boxWidth / 2),
                    'y_center' => ($detection['y1'] / $stored['height']) + ($boxHeight / 2),
                    'width' => $boxWidth,
                    'height' => $boxHeight,
                    'annotator_id' => $job->user_id,
                ]);
            }
        } catch (\Throwable $e) {
            Log::error('DigitisationDetectionReviewController: failed to import candidate PCD image', [
                'job_id' => $jobId,
                'image_id' => $imageId,
                'error' => $e->getMessage(),
            ]);
        }

        return response()->json(['message' => 'OK'], 200);
    }
}
