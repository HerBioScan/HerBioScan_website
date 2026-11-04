<?php

namespace App\Http\Controllers;

use App\Models\AuditLog;
use App\Models\ExtractJob;
use App\Models\ExtractJobComponent;
use App\Models\ExtractJobImage;
use App\Services\SegmentationEditService;
use App\Services\SegmentationResegmentService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Changes to a sheet's segmentation. Only the job's owner or an admin may call these (403 for any
 * other signed-in user); every lookup is scoped through the job, so a component id from another job
 * is a 404. Each endpoint answers with the refreshed sheet document the review page renders.
 */
class SegmentationEditController extends Controller
{
    /** Same cap as Herbascan's MAX_POLYGON_POINTS. */
    private const MAX_POLYGON_POINTS = 2000;

    /** Same caps as Herbascan's MAX_RESEGMENT_BOXES_PER_IMAGE / MAX_RESEGMENT_IMAGES. */
    private const MAX_BOXES_PER_SHEET = 100;

    private const MAX_RESEGMENT_SHEETS = 50;

    /** Smaller than this and SAM has nothing to segment. */
    private const MIN_BOX_SIDE_PX = 8;

    public function __construct(
        private readonly SegmentationEditService $edits,
        private readonly SegmentationResegmentService $resegment,
        private readonly SegmentationReviewController $review,
    ) {}

    public function accept(string $externalJobId, int $imageId, Request $request): JsonResponse
    {
        [$job, $image] = $this->editable($externalJobId, $imageId, $request);
        if ($this->hasBoxChanges($image)) {
            return $this->unprocessable('Re-segment or discard the box changes before accepting this sheet.');
        }
        $this->edits->accept($image, $request->user());
        AuditLog::record('sheet.accepted', 'extract_job_image', $image->image_id, null, ['job' => $job->external_job_id]);

        return $this->sheet($job, $image);
    }

    public function reopen(string $externalJobId, int $imageId, Request $request): JsonResponse
    {
        [$job, $image] = $this->editable($externalJobId, $imageId, $request);
        abort_unless($request->user()->canReopenAcceptedSheets(), 403, 'Only senior botanists or admins can reopen an accepted sheet.');
        if ($this->hasBoxChanges($image)) {
            return $this->unprocessable('Re-segment or discard the box changes first.');
        }
        $this->edits->reopen($image);
        AuditLog::record('sheet.reopened', 'extract_job_image', $image->image_id, null, ['job' => $job->external_job_id]);

        return $this->sheet($job, $image);
    }

    public function deleteComponent(string $externalJobId, int $imageId, int $componentId, Request $request): JsonResponse
    {
        [$job, $image, $component] = $this->editable($externalJobId, $imageId, $request, $componentId);
        $this->edits->delete($component, $request->user());

        return $this->sheet($job, $image);
    }

    public function restoreComponent(string $externalJobId, int $imageId, int $componentId, Request $request): JsonResponse
    {
        [$job, $image, $component] = $this->editable($externalJobId, $imageId, $request, $componentId);
        $this->edits->restore($component, $request->user());

        return $this->sheet($job, $image);
    }

    public function savePolygon(string $externalJobId, int $imageId, int $componentId, Request $request): JsonResponse
    {
        [$job, $image, $component] = $this->editable($externalJobId, $imageId, $request, $componentId);

        if ($component->status === 'deleted') {
            return $this->unprocessable('Restore the component before changing its outline.');
        }

        $polygon = $this->validPolygon($request, $image);
        if (is_string($polygon)) {
            return $this->unprocessable($polygon);
        }

        try {
            $this->edits->savePolygon($job, $image, $component, $polygon, $request->user());
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], $e->getCode() === 422 ? 422 : 502);
        }

        return $this->sheet($job, $image);
    }

    public function setScale(string $externalJobId, int $imageId, Request $request): JsonResponse
    {
        [$job, $image] = $this->editable($externalJobId, $imageId, $request);

        // Wide enough for a 10 MP scan (~30 px/cm) up to a 150 MP one (~400 px/cm), with headroom.
        $validated = $request->validate(['px_per_cm' => ['required', 'numeric', 'min:1', 'max:10000']]);
        $this->edits->setScale($job, $image, (float) $validated['px_per_cm'], 'manual');

        return $this->sheet($job, $image);
    }

    public function resetScale(string $externalJobId, int $imageId, Request $request): JsonResponse
    {
        [$job, $image] = $this->editable($externalJobId, $imageId, $request);
        $this->edits->resetScale($job, $image);

        return $this->sheet($job, $image);
    }

    /**
     * Replace the sheet's staged box corrections (an empty list discards them). Nothing is segmented
     * yet: the sheet becomes `needs_resegment` until resegment() sends it to Herbascan.
     */
    public function stageBoxes(string $externalJobId, int $imageId, Request $request): JsonResponse
    {
        [$job, $image] = $this->editable($externalJobId, $imageId, $request);

        $boxes = $this->validBoxes($request, $image);
        if (is_string($boxes)) {
            return $this->unprocessable($boxes);
        }

        $this->resegment->stage($image, $boxes, $request->user());

        return $this->sheet($job, $image);
    }

    /**
     * Send the sheets that have staged boxes (all of the job's, or the given `image_ids`) to Herbascan
     * in one request. Answers at once; the sheets report `resegmenting` until the callback merges them.
     */
    public function resegment(string $externalJobId, Request $request): JsonResponse
    {
        $job = ExtractJob::where('external_job_id', $externalJobId)->first();
        abort_if($job === null, 404, 'Digitisation job not found.');
        abort_unless($job->isEditableBy($request->user()), 403, 'Only the owner of this job or an admin can change its segmentation.');

        $validated = $request->validate([
            'image_ids' => ['sometimes', 'array', 'max:'.self::MAX_RESEGMENT_SHEETS],
            'image_ids.*' => ['integer'],
        ]);

        // A request that never reported back (stale) can be sent again; a live one cannot.
        $waiting = $job->images()
            ->whereNotNull('components_imported_at')
            ->whereIn('review_status', ['needs_resegment', 'resegmenting'])
            ->whereNotNull('pending_boxes')
            ->when(isset($validated['image_ids']), fn ($query) => $query->whereIn('image_id', $validated['image_ids']))
            ->orderBy('image_id')
            ->get()
            ->reject(fn (ExtractJobImage $image) => $image->isResegmenting())
            ->values();

        if ($waiting->isEmpty()) {
            return $this->unprocessable('No sheet is waiting for re-segmentation.');
        }
        if ($waiting->count() > self::MAX_RESEGMENT_SHEETS) {
            return $this->unprocessable('Re-segment at most '.self::MAX_RESEGMENT_SHEETS.' sheets at once.');
        }
        if ($waiting->pluck('original_filename')->duplicates()->isNotEmpty()) {
            return $this->unprocessable('Two of these sheets share a file name; re-segment them one at a time.');
        }

        $requestId = $this->resegment->request($job, $waiting);

        return response()->json([
            'request_id' => $requestId,
            'sheets' => $this->review->summaries($job, $waiting->pluck('image_id')->all()),
        ], 202);
    }

    /**
     * The job, sheet and (optionally) component, all scoped to each other. 404 for an unknown job,
     * a sheet without review data or a component of another sheet; 403 when the user cannot edit.
     *
     * @return array{0: ExtractJob, 1: ExtractJobImage, 2?: ExtractJobComponent}
     */
    private function editable(string $externalJobId, int $imageId, Request $request, ?int $componentId = null): array
    {
        $job = ExtractJob::where('external_job_id', $externalJobId)->first();
        abort_if($job === null, 404, 'Digitisation job not found.');
        abort_unless($job->isEditableBy($request->user()), 403, 'Only the owner of this job or an admin can change its segmentation.');

        $image = $job->images()->where('image_id', $imageId)->whereNotNull('components_imported_at')->first();
        abort_if($image === null, 404, 'No segmentation review data for this image.');
        // The result of a running re-segmentation replaces components; edits made now would be lost or clash.
        abort_if($image->isResegmenting(), 409, 'This sheet is being re-segmented. Try again when it finishes.');

        if ($componentId === null) {
            return [$job, $image];
        }

        $component = $image->components()->where('component_id', $componentId)->first();
        abort_if($component === null, 404, 'Component not found on this image.');

        return [$job, $image, $component];
    }

    /**
     * The polygon as a clean list of [x, y] floats, or an error message. Points must lie inside the
     * frame Herbascan analysed; with an unknown frame nothing can be checked, so it is refused.
     *
     * @return array<int, array{0: float, 1: float}>|string
     */
    private function validPolygon(Request $request, ExtractJobImage $image): array|string
    {
        $request->validate([
            'polygon' => ['required', 'array', 'min:3', 'max:'.self::MAX_POLYGON_POINTS],
            'polygon.*' => ['required', 'array', 'size:2'],
            'polygon.*.*' => ['required', 'numeric'],
        ]);

        $width = $image->analysis_width;
        $height = $image->analysis_height;
        if (! $width || ! $height) {
            return 'The size of the analysed image is unknown, so the outline cannot be checked.';
        }

        $points = [];
        foreach ($request->input('polygon') as $point) {
            [$x, $y] = array_map('floatval', array_values($point));
            if (! is_finite($x) || ! is_finite($y) || $x < 0 || $y < 0 || $x > $width || $y > $height) {
                return "Every point must lie inside the image ({$width} x {$height}).";
            }
            $points[] = [round($x, 2), round($y, 2)];
        }

        return $points;
    }

    /**
     * The staged boxes as clean {component_id, class_id, bbox} entries, or an error message. Boxes are
     * whole pixels, clamped to the frame Herbascan analysed (which must be known); each must stay a usable size.
     *
     * @return array<int, array{component_id: int|null, class_id: int, bbox: array<int, float>}>|string
     */
    private function validBoxes(Request $request, ExtractJobImage $image): array|string
    {
        $request->validate([
            'boxes' => ['present', 'array', 'max:'.self::MAX_BOXES_PER_SHEET],
            'boxes.*.component_id' => ['nullable', 'integer'],
            'boxes.*.class_id' => ['required', 'integer', Rule::in(array_keys(DigitisationController::PLANT_CLASSES))],
            'boxes.*.bbox' => ['required', 'array', 'size:4'],
            'boxes.*.bbox.*' => ['required', 'numeric'],
        ]);

        $width = $image->analysis_width;
        $height = $image->analysis_height;
        $boxes = $request->input('boxes');
        if ($boxes !== [] && (! $width || ! $height)) {
            return 'The size of the analysed image is unknown, so the boxes cannot be checked.';
        }

        $components = $image->components()->where('status', '!=', 'deleted')->pluck('component_id')->all();
        $clean = [];
        $seen = [];
        foreach ($boxes as $box) {
            $componentId = isset($box['component_id']) ? (int) $box['component_id'] : null;
            if ($componentId !== null && ! in_array($componentId, $components, true)) {
                return 'A box refers to a component that is not on this sheet or has been deleted.';
            }
            if ($componentId !== null && isset($seen[$componentId])) {
                return 'A component can only have one box.';
            }
            $seen[$componentId] = true;

            // Whole pixels: Herbascan truncates a box to integers, so this is exactly what it segments
            // and what the result is matched against.
            [$x1, $y1, $x2, $y2] = array_map(fn ($value) => round((float) $value), array_values($box['bbox']));
            [$x1, $x2] = [max(0.0, min($x1, $width)), max(0.0, min($x2, $width))];
            [$y1, $y2] = [max(0.0, min($y1, $height)), max(0.0, min($y2, $height))];
            if ($x2 - $x1 < self::MIN_BOX_SIDE_PX || $y2 - $y1 < self::MIN_BOX_SIDE_PX) {
                return 'Every box must be at least '.self::MIN_BOX_SIDE_PX.' pixels on each side and inside the image.';
            }

            $clean[] = [
                'component_id' => $componentId,
                'class_id' => (int) $box['class_id'],
                'bbox' => [(int) $x1, (int) $y1, (int) $x2, (int) $y2],
            ];
        }

        return $clean;
    }

    /** Boxes are staged or in flight; the sheet cannot be accepted or reopened until they are resolved. */
    private function hasBoxChanges(ExtractJobImage $image): bool
    {
        return in_array($image->review_status, ['needs_resegment', 'resegmenting'], true);
    }

    private function sheet(ExtractJob $job, ExtractJobImage $image): JsonResponse
    {
        return response()->json($this->review->sheetPayload($job, $image->image_id));
    }

    private function unprocessable(string $message): JsonResponse
    {
        return response()->json(['message' => $message], 422);
    }
}
