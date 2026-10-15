<?php

namespace App\Http\Controllers;

use App\Models\PcdAnnotation;
use App\Models\PcdImage;
use App\Services\HerbascanService;
use App\Services\PcdClassSampleService;
use App\Services\PcdDatasetExportService;
use App\Services\PcdImageStorageService;
use App\Services\PcdInferenceService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Fixed PCD (Plant Component Detector) class list, matching
 * herbascan/detection/detectors.py's PLANT_CLASSES in the Herbascan repo.
 */
class PcdAnnotationController extends Controller
{
    /**
     * One sample image per class for the annotation guide (url null = none yet).
     */
    public function classSamples(PcdClassSampleService $samples): JsonResponse
    {
        return response()->json(['samples' => $samples->samples()]);
    }

    /**
     * List uploaded PCD images, for the PCD tab of the manual-annotation page.
     */
    public function index(): JsonResponse
    {
        $images = PcdImage::query()
            ->with('sourceExtractJobImage.job:job_id,external_job_id,job_name')
            ->withCount('annotations')
            ->latest()
            ->get()
            ->map(fn (PcdImage $image) => [
                'id' => $image->image_id,
                'originalFilename' => $image->original_filename,
                'uploadFolder' => $image->upload_folder,
                'thumbnailUrl' => $image->thumbnail_path
                    ? Storage::disk('s3')->temporaryUrl($image->thumbnail_path, now()->addMinutes(15))
                    : null,
                'width' => $image->width,
                'height' => $image->height,
                'split' => $image->split,
                'annotationCount' => $image->annotations_count,
                'source' => $image->source,
                // Set only for digitisation-sourced images, so the PCD list can
                // separate them from manual uploads and group them by job.
                'jobId' => $image->sourceExtractJobImage?->job?->external_job_id,
                'jobName' => $image->sourceExtractJobImage?->job?->job_name,
                'verifiedAt' => $image->verified_at?->format('d/m/Y H:i'),
                'createdAt' => $image->created_at?->format('d/m/Y H:i'),
            ]);

        return response()->json(['images' => $images]);
    }

    /**
     * Upload a new raw training image.
     */
    public function store(Request $request, PcdImageStorageService $storage): JsonResponse
    {
        $validated = $request->validate([
            // Full-resolution herbarium sheet scans can be large. PHP's
            // upload_max_filesize/post_max_size must be >= this; `composer serve`
            // (composer.json) sets 200M. Keep in sync with PCD_MAX_UPLOAD_MB in annotate.tsx.
            'image' => ['required', 'image', 'max:102400'],
            // Relative folder path from webkitRelativePath, e.g.
            // "batch_2026-09/site_a" — absent for the plain multi-file picker.
            'upload_folder' => ['nullable', 'string', 'max:255'],
        ]);

        $file = $validated['image'];
        assert($file instanceof UploadedFile);

        $stored = $storage->storeFromBytes(
            file_get_contents($file->getRealPath()),
            $file->getClientOriginalName(),
        );

        $image = PcdImage::create([
            'original_filename' => $file->getClientOriginalName(),
            'upload_folder' => $validated['upload_folder'] ?? null,
            'storage_path' => $stored['storagePath'],
            'display_path' => $stored['displayPath'],
            'thumbnail_path' => $stored['thumbnailPath'],
            'width' => $stored['width'],
            'height' => $stored['height'],
            // Assigned immediately so the dataset stays balanced without a
            // manual split step — see PcdImage::nextSplit().
            'split' => PcdImage::nextSplit(),
            'uploaded_by' => $request->user()->user_id,
        ]);

        return response()->json([
            'message' => 'Image uploaded.',
            'id' => $image->image_id,
            'image' => [
                'id' => $image->image_id,
                'originalFilename' => $image->original_filename,
                'uploadFolder' => $image->upload_folder,
                'thumbnailUrl' => Storage::disk('s3')->temporaryUrl($stored['thumbnailPath'], now()->addMinutes(15)),
                'width' => $image->width,
                'height' => $image->height,
                'split' => $image->split,
                'annotationCount' => 0,
                'source' => $image->source,
                'jobId' => null,
                'jobName' => null,
                'verifiedAt' => null,
                'createdAt' => $image->created_at?->format('d/m/Y H:i'),
            ],
        ]);
    }

    /**
     * Return image URLs and any saved annotations, for the editor to load.
     */
    public function show(PcdImage $image): JsonResponse
    {
        return response()->json([
            'id' => $image->image_id,
            'originalFilename' => $image->original_filename,
            'width' => $image->width,
            'height' => $image->height,
            'split' => $image->split,
            'source' => $image->source,
            'verifiedAt' => $image->verified_at?->format('d/m/Y H:i'),
            'displayUrl' => Storage::disk('s3')->temporaryUrl($image->display_path ?? $image->storage_path, now()->addMinutes(15)),
            'annotations' => $image->annotations()->get()->map(fn (PcdAnnotation $annotation) => [
                'id' => $annotation->annotation_id,
                'classId' => $annotation->class_id,
                'xCenter' => (float) $annotation->x_center,
                'yCenter' => (float) $annotation->y_center,
                'width' => (float) $annotation->width,
                'height' => (float) $annotation->height,
            ]),
        ]);
    }

    /**
     * Run PCD inference on this image and return raw (unsaved) detections,
     * normalized to the same [0,1] shape as saved annotations.
     */
    public function infer(PcdImage $image, PcdInferenceService $inference): JsonResponse
    {
        $contents = Storage::disk('s3')->get($image->storage_path);

        $detections = $inference->detect($contents, $image->original_filename);

        $boxes = array_map(function (array $detection) use ($image) {
            $boxWidth = ($detection['x2'] - $detection['x1']) / $image->width;
            $boxHeight = ($detection['y2'] - $detection['y1']) / $image->height;

            return [
                'classId' => $detection['class_id'],
                'xCenter' => ($detection['x1'] / $image->width) + ($boxWidth / 2),
                'yCenter' => ($detection['y1'] / $image->height) + ($boxHeight / 2),
                'width' => $boxWidth,
                'height' => $boxHeight,
            ];
        }, $detections);

        return response()->json(['boxes' => $boxes]);
    }

    /**
     * Replace the full set of saved annotations for this image.
     */
    public function saveAnnotations(Request $request, PcdImage $image): JsonResponse
    {
        $validated = $request->validate([
            'boxes' => ['required', 'array'],
            'boxes.*.class_id' => ['required', 'integer', 'between:0,10'],
            'boxes.*.x_center' => ['required', 'numeric', 'between:0,1'],
            'boxes.*.y_center' => ['required', 'numeric', 'between:0,1'],
            'boxes.*.width' => ['required', 'numeric', 'between:0,1'],
            'boxes.*.height' => ['required', 'numeric', 'between:0,1'],
        ]);

        DB::transaction(function () use ($validated, $image, $request) {
            $image->annotations()->delete();

            foreach ($validated['boxes'] as $box) {
                $image->annotations()->create([
                    'class_id' => $box['class_id'],
                    'x_center' => $box['x_center'],
                    'y_center' => $box['y_center'],
                    'width' => $box['width'],
                    'height' => $box['height'],
                    'annotator_id' => $request->user()->user_id,
                ]);
            }

            // Replacing the box set invalidates any prior verification — an
            // edited (possibly wrong) set must be re-approved before it
            // counts toward the retrain threshold or gets exported.
            if ($image->verified_at !== null) {
                $image->update(['verified_at' => null, 'verified_by' => null]);
            }
        });

        return response()->json(['message' => 'Annotations saved.']);
    }

    /**
     * Human-approval checkpoint: mark this image's current annotations as
     * reviewed and correct. Required before the image counts toward the
     * retrain threshold or is included in any dataset export.
     *
     * For a digitisation-sourced image awaiting HerbaScan's detection
     * review pause, this also resumes that image's pipeline with the
     * accepted boxes (best-effort — a failed resume still leaves the local
     * verification in place, since the annotation is valid PCD training
     * data either way).
     */
    public function verify(Request $request, PcdImage $image, HerbascanService $herbascan): JsonResponse
    {
        if ($image->annotations()->count() === 0) {
            return response()->json(['message' => 'Annotate this image before verifying it.'], 422);
        }

        $image->update([
            'verified_at' => now(),
            'verified_by' => $request->user()->user_id,
        ]);

        $resumed = false;

        if ($image->source === 'digitisation') {
            $jobImage = $image->sourceExtractJobImage;

            if ($jobImage && $jobImage->detections_payload && $jobImage->pcd_resumed_at === null) {
                try {
                    $boxes = $image->annotations()->get()->map(fn (PcdAnnotation $annotation) => [
                        'class_id' => $annotation->class_id,
                        'x1' => ((float) $annotation->x_center - (float) $annotation->width / 2) * $image->width,
                        'y1' => ((float) $annotation->y_center - (float) $annotation->height / 2) * $image->height,
                        'x2' => ((float) $annotation->x_center + (float) $annotation->width / 2) * $image->width,
                        'y2' => ((float) $annotation->y_center + (float) $annotation->height / 2) * $image->height,
                    ])->all();

                    $herbascan->resumeDetectionReview($jobImage->job->external_job_id, (string) $jobImage->image_id, $boxes);

                    $jobImage->update(['pcd_resumed_at' => now()]);
                    $resumed = true;
                } catch (\Throwable $e) {
                    Log::warning('PcdAnnotationController::verify: failed to resume digitisation review', [
                        'pcd_image_id' => $image->image_id,
                        'extract_job_image_id' => $jobImage->image_id,
                        'error' => $e->getMessage(),
                    ]);
                }
            }
        }

        return response()->json(['message' => 'Image verified.', 'resumed' => $resumed]);
    }

    /**
     * Delete an uploaded image, its stored files, and its annotations.
     */
    public function destroy(PcdImage $image): JsonResponse
    {
        foreach ([$image->storage_path, $image->display_path, $image->thumbnail_path] as $path) {
            if ($path) {
                Storage::disk('s3')->delete($path);
            }
        }

        $image->delete();

        return response()->json(['message' => 'Image deleted.']);
    }

    /**
     * Delete a checkbox-selected batch of images (and their files/annotations)
     * in one request.
     */
    public function bulkDestroy(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'ids' => ['required', 'array', 'min:1'],
            'ids.*' => ['integer'],
        ]);

        $images = PcdImage::whereIn('image_id', $validated['ids'])->get();

        foreach ($images as $image) {
            foreach ([$image->storage_path, $image->display_path, $image->thumbnail_path] as $path) {
                if ($path) {
                    Storage::disk('s3')->delete($path);
                }
            }
        }

        PcdImage::whereIn('image_id', $images->pluck('image_id'))->delete();

        return response()->json(['message' => 'Deleted '.$images->count().' image(s).']);
    }

    /**
     * Download a YOLO-format images/+labels/ tree as a zip, split into
     * train/val/test folders. Images with no assigned split, or with no
     * annotations yet, are excluded.
     */
    public function export(PcdDatasetExportService $exportService): BinaryFileResponse|JsonResponse
    {
        try {
            ['path' => $zipPath] = $exportService->buildZip();
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()
            ->download($zipPath, 'pcd-yolo-export-'.now()->format('Ymd-His').'.zip')
            ->deleteFileAfterSend(true);
    }
}
