<?php

namespace App\Http\Controllers;

use App\Models\ExtractJob;
use App\Models\ExtractJobComponent;
use App\Models\ExtractJobImage;
use App\Models\PlantMeasurement;
use App\Services\UploadStorageService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Intervention\Image\Drivers\Gd\Driver;
use Intervention\Image\ImageManager;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * What HerbaScan segmented on each sheet, and (for the owner or an admin) the tools to correct it.
 * Everything here requires a logged-in user. Any signed-in user can read a job; changing it is limited
 * to the job's owner or an admin (ExtractJob::isEditableBy), and everyone else gets `can_edit: false`
 * and a 403 on the edit endpoints.
 */
class SegmentationReviewController extends Controller
{
    /**
     * A sheet whose lowest segmentation_score is under this sorts to the top of the review
     * list. Chosen from the Phase 0 measurement: it flags ~11% of leaves.
     */
    public const LOW_SCORE_THRESHOLD = 0.93;

    public function __construct(private readonly UploadStorageService $uploadStorage)
    {
    }

    public function page(string $externalJobId, Request $request): Response
    {
        $job = $this->accessibleJob($externalJobId, $request);
        abort_if($job === null, 404);

        // The list and the first sheet ride along with the page, so the review opens without two
        // chained requests before the image can start loading.
        $list = $this->sheetsPayload($job, $request);
        // ?image= lets the Editing page open the review on a particular sheet.
        $requested = $request->integer('image');
        $focusId = collect($list['sheets'])->contains('image_id', $requested) ? $requested : null;
        $firstId = $focusId ?? $list['sheets'][0]['image_id'] ?? null;

        return Inertia::render('user/segmentation-review', [
            'jobId' => $job->external_job_id,
            'jobName' => $job->job_name,
            'canEdit' => $job->isEditableBy($request->user()),
            'canReopen' => $request->user()->canReopenAcceptedSheets(),
            'focusImageId' => $focusId,
            'initialSheets' => $list,
            'initialSheet' => $firstId === null ? null : $this->sheetPayload($job, $firstId),
        ]);
    }

    /** Sheet list for a job, the ones that most need a look first. */
    public function sheets(string $externalJobId, Request $request): JsonResponse
    {
        $job = $this->accessibleJob($externalJobId, $request);
        if ($job === null) {
            return $this->notFound('Digitisation job not found.');
        }

        return response()->json($this->sheetsPayload($job, $request));
    }

    /**
     * The sheet list document: the sheets plus what the page needs around them.
     *
     * @return array<string, mixed>
     */
    private function sheetsPayload(ExtractJob $job, Request $request): array
    {
        $images = $this->imagesWithStats($job)
            ->orderBy('image_id')
            ->get();

        $withData = $images->filter(fn (ExtractJobImage $image) => $image->components_imported_at !== null);

        $sheets = $withData
            ->map(fn (ExtractJobImage $image) => $this->summary($image))
            ->sortBy([
                fn ($a, $b) => count($b['attention']) <=> count($a['attention']),
                // unknown quality sorts as the worst, but after the sheets with a concrete reason
                fn ($a, $b) => ($a['min_segmentation_score'] ?? -1) <=> ($b['min_segmentation_score'] ?? -1),
                fn ($a, $b) => $a['image_id'] <=> $b['image_id'],
            ])
            ->values()
            ->all();

        return [
            'job_id' => $job->external_job_id,
            'job_name' => $job->job_name,
            'status' => $job->status,
            'can_edit' => $job->isEditableBy($request->user()),
            'low_score_threshold' => self::LOW_SCORE_THRESHOLD,
            // For the box editor's class picker.
            'plant_classes' => collect(DigitisationController::PLANT_CLASSES)
                ->map(fn (string $name, int $id) => ['id' => $id, 'name' => $name])
                ->values()
                ->all(),
            'sheets_without_review_data' => $images->count() - $withData->count(),
            'sheets' => $sheets,
        ];
    }

    /** One sheet: every component with its polygon, and the detections that never became a mask. */
    public function sheet(string $externalJobId, int $imageId, Request $request): JsonResponse
    {
        $job = $this->accessibleJob($externalJobId, $request);
        $payload = $job === null ? null : $this->sheetPayload($job, $imageId);

        return $payload === null
            ? $this->notFound('No segmentation review data for this image.')
            : response()->json($payload);
    }

    /**
     * The sheet document the review page renders; the edit endpoints return it too, so the page can
     * replace its state with one response. Null when the sheet is not in this job or has no review data.
     *
     * @return array<string, mixed>|null
     */
    public function sheetPayload(ExtractJob $job, int $imageId): ?array
    {
        $image = $this->imagesWithStats($job)->where('image_id', $imageId)->first();

        if ($image === null || $image->components_imported_at === null) {
            return null;
        }

        $components = $image->components()
            ->orderBy('component_id')
            ->get()
            ->map(fn (ExtractJobComponent $component) => [
                'component_id' => $component->component_id,
                'class_id' => $component->class_id,
                'class_name' => $component->class_name,
                'bbox_xyxy' => $component->bbox_xyxy,
                'polygon' => $component->polygon,
                'detector_score' => $component->detector_score,
                'segmentation_score' => $component->segmentation_score,
                'leaf_name' => $component->leaf_name,
                'area_px' => $component->area_px,
                'perimeter_px' => $component->perimeter_px,
                'long_px' => $component->long_px,
                'short_px' => $component->short_px,
                'area_cm2' => $component->area_cm2,
                'perimeter_cm' => $component->perimeter_cm,
                'long_cm' => $component->long_cm,
                'short_cm' => $component->short_cm,
                'status' => $component->status,
                'source' => $component->source,
            ])
            ->all();

        return $this->summary($image) + [
            'image_url' => route('segmentation.review.image', [
                'externalJobId' => $job->external_job_id,
                'imageId' => $image->image_id,
            ]),
            'components' => $components,
            'dropped' => $image->dropped_detections ?? [],
        ];
    }

    /**
     * Sheet summaries (no polygons) for the given sheets of a job.
     *
     * @param  int[]  $imageIds
     * @return array<int, array<string, mixed>>
     */
    public function summaries(ExtractJob $job, array $imageIds): array
    {
        return $this->imagesWithStats($job)
            ->whereIn('image_id', $imageIds)
            ->orderBy('image_id')
            ->get()
            ->map(fn (ExtractJobImage $image) => $this->summary($image))
            ->all();
    }

    /** The job's sheets with the component count and lowest score of the components still in play. */
    private function imagesWithStats(ExtractJob $job)
    {
        $notDeleted = fn ($query) => $query->where('status', '!=', 'deleted');

        return $job->images()
            ->with('reviewer:user_id,name')
            ->withCount(['components' => $notDeleted])
            ->withMin(['components' => $notDeleted], 'segmentation_score');
    }

    /**
     * The job's measurements as they stand after review, with a review_status per row
     * (unreviewed | confirmed | edited). Deleted components are left out. Built from the database,
     * so edits show; the file HerbaScan wrote (digitisation.results.download) never changes.
     */
    public function measurementsCsv(string $externalJobId, Request $request): StreamedResponse|JsonResponse
    {
        $job = $this->accessibleJob($externalJobId, $request);
        if ($job === null) {
            return $this->notFound('Digitisation job not found.');
        }

        $status = ExtractJobComponent::whereIn('image_id', $job->images()->select('image_id'))
            ->whereNotNull('leaf_name')
            ->pluck('status', 'leaf_name');

        $rows = PlantMeasurement::withoutDeletedComponents(PlantMeasurement::where('job_id', $job->getKey()))
            ->orderBy('measurement_id')
            ->get();

        $columns = ['component_name', 'component_type', 'area', 'perimeter', 'bbox_min_long_side',
            'bbox_min_short_side', 'aspect_ratio', 'units', 'conversion_factor'];

        return response()->streamDownload(function () use ($rows, $columns, $status) {
            $out = fopen('php://output', 'w');
            fputcsv($out, [...$columns, 'review_status']);
            foreach ($rows as $row) {
                $state = $status[$row->component_name] ?? 'pending';
                fputcsv($out, [
                    ...array_map(fn (string $column) => $this->csvCell($row->{$column}), $columns),
                    $state === 'pending' ? 'unreviewed' : $state,
                ]);
            }
            fclose($out);
        }, $job->external_job_id.'-measurements.csv', ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    /** Names come from uploaded filenames; stop a spreadsheet reading one as a formula. */
    private function csvCell(mixed $value): mixed
    {
        return is_string($value) && $value !== '' && str_contains('=+-@', $value[0]) ? "'".$value : $value;
    }

    /**
     * The file HerbaScan analysed: the upright copy when the sheet was rotated, else the original upload
     * (EXIF orientation applies in the browser the same way it does in OpenCV, so polygon coordinates
     * line up with this file).
     */
    public function image(string $externalJobId, int $imageId, Request $request): BinaryFileResponse|JsonResponse
    {
        $job = $this->accessibleJob($externalJobId, $request);
        $image = $job?->images()->where('image_id', $imageId)->first();

        if ($image === null || ! is_string($image->stored_path) || $image->stored_path === '') {
            return $this->notFound('Image not found for this job.');
        }

        $headers = ['Cache-Control' => 'private, max-age=600'];
        $absolutePath = $this->uploadStorage->absolutePath($image->analysedPath());

        if (! file_exists($absolutePath)) {
            $absolutePath = Storage::disk('public')->path($image->stored_path);
            if (! file_exists($absolutePath)) {
                return $this->notFound('Image file is missing on disk.');
            }
        }

        // ?w=N: a copy at most N px wide. A full-size sheet scan is ~100 megapixels, which the browser
        // struggles to redraw on every zoom or jump. Outlines use the full frame's coordinates and the
        // SVG scales the copy to that frame, so nothing else changes.
        $width = $request->integer('w');
        if ($width >= 256 && $width <= 4096) {
            $absolutePath = $this->previewPath($absolutePath, $width) ?? $absolutePath;
        }

        return response()->file($absolutePath, $headers);
    }

    /** A cached JPEG of the file at most $width px wide; null on failure, so the original is served. */
    private function previewPath(string $source, int $width): ?string
    {
        $cached = storage_path('framework/cache/review-previews/'.md5($source.filemtime($source)).'_'.$width.'.jpg');
        if (file_exists($cached)) {
            return $cached;
        }

        try {
            if (! is_dir(dirname($cached))) {
                mkdir(dirname($cached), 0775, true);
            }
            $copy = (new ImageManager(new Driver()))->read($source);
            if ($copy->width() > $width) {
                $copy->scaleDown(width: $width);
            }
            $copy->toJpeg(85)->save($cached);

            return $cached;
        } catch (\Throwable $e) {
            report($e);

            return null;
        }
    }

    /** The job if it exists and the user may read it (any signed-in user); null (-> 404) otherwise. */
    private function accessibleJob(string $externalJobId, Request $request): ?ExtractJob
    {
        $job = ExtractJob::where('external_job_id', $externalJobId)->first();

        return $job?->isViewableBy($request->user()) ? $job : null;
    }

    /**
     * @return array<string, mixed>
     */
    private function summary(ExtractJobImage $image): array
    {
        $minScore = $image->components_min_segmentation_score;
        $minScore = $minScore === null ? null : (float) $minScore;
        $dropped = count($image->dropped_detections ?? []);
        $components = (int) $image->components_count;

        $attention = array_keys(array_filter([
            'no_components' => $components === 0,
            'dropped' => $dropped > 0,
            'low_score' => $minScore !== null && $minScore < self::LOW_SCORE_THRESHOLD,
        ]));

        // A request that never reported back is shown as failed, so the sheet is not stuck "running".
        $lost = $image->review_status === 'resegmenting' && ! $image->isResegmenting();
        $status = $lost ? 'needs_resegment' : $image->review_status;

        return [
            'image_id' => $image->image_id,
            'filename' => $image->original_filename,
            'review_status' => $status,
            // Staged box corrections, drawn dashed until they are re-segmented.
            'pending_boxes' => array_map(
                static fn (array $box) => ['component_id' => $box['component_id'], 'class_id' => $box['class_id'], 'bbox' => $box['bbox']],
                $image->pending_boxes ?? [],
            ),
            'resegment_error' => $lost ? 'The re-segmentation did not report back. Try again.' : $image->resegment_error,
            'resegment_requested_at' => $status === 'resegmenting' ? $image->resegment_requested_at?->toIso8601String() : null,
            'component_count' => $components,
            'min_segmentation_score' => $minScore,
            'dropped_count' => $dropped,
            'attention' => $attention,
            'px_per_cm' => $image->px_per_cm,
            'px_per_cm_source' => $image->px_per_cm_source,
            'px_per_cm_detected' => $image->px_per_cm_detected,
            'reviewed_at' => $image->reviewed_at?->toIso8601String(),
            'reviewed_by' => $image->reviewer?->name,
            'analysis_width' => $image->analysis_width,
            'analysis_height' => $image->analysis_height,
            // The served file is already upright once an upright copy exists, so turn it no further;
            // sheets submitted before upright copies were made keep the CSS turn.
            'rotation' => $image->upright_path ? 0 : ((int) $image->effectiveRotation() % 360 + 360) % 360,
        ];
    }

    private function notFound(string $message): JsonResponse
    {
        return response()->json(['message' => $message], 404);
    }
}
