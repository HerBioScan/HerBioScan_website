<?php

namespace App\Http\Controllers;

use App\Models\ExtractJob;
use App\Models\ExtractJobComponent;
use App\Models\ExtractJobImage;
use App\Services\SegmentationEditService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Changes to a sheet's segmentation. Only the job's owner or an admin may call these (403 for any
 * other signed-in user); every lookup is scoped through the job, so a component id from another job
 * is a 404. Each endpoint answers with the refreshed sheet document the review page renders.
 */
class SegmentationEditController extends Controller
{
    /** Same cap as Herbascan's MAX_POLYGON_POINTS. */
    private const MAX_POLYGON_POINTS = 2000;

    public function __construct(
        private readonly SegmentationEditService $edits,
        private readonly SegmentationReviewController $review,
    ) {}

    public function accept(string $externalJobId, int $imageId, Request $request): JsonResponse
    {
        [$job, $image] = $this->editable($externalJobId, $imageId, $request);
        $this->edits->accept($image, $request->user());

        return $this->sheet($job, $image);
    }

    public function reopen(string $externalJobId, int $imageId, Request $request): JsonResponse
    {
        [$job, $image] = $this->editable($externalJobId, $imageId, $request);
        $this->edits->reopen($image);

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

    private function sheet(ExtractJob $job, ExtractJobImage $image): JsonResponse
    {
        return response()->json($this->review->sheetPayload($job, $image->image_id));
    }

    private function unprocessable(string $message): JsonResponse
    {
        return response()->json(['message' => $message], 422);
    }
}
