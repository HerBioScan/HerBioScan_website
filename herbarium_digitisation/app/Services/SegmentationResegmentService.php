<?php

namespace App\Services;

use App\Http\Controllers\DigitisationController;
use App\Jobs\SubmitResegmentJob;
use App\Jobs\SyncComponentCropsJob;
use App\Models\ExtractJob;
use App\Models\ExtractJobComponent;
use App\Models\ExtractJobImage;
use App\Models\PlantMeasurement;
use App\Models\User;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * Box corrections: a reviewer moves, resizes, reclassifies or adds boxes, and Herbascan re-segments
 * only those boxes. Untouched components are never sent, so they cannot change and nothing has to
 * be matched against a second SAM run.
 *
 * Sheet states: pending/confirmed -> needs_resegment (boxes staged) -> resegmenting (request sent)
 * -> pending (merged). A failed request goes back to needs_resegment with the reason.
 *
 * plant_measurements rows are only updated in place or appended here, never deleted: outputs()
 * pairs rows with callback_payload by position, and the appended rows it cannot pair take their
 * sheet from their component instead.
 */
class SegmentationResegmentService
{
    /** A result belongs to the box that was sent when the two overlap at least this much. */
    private const MATCH_IOU = 0.9;

    /** A model detection that never became a mask is dropped from view once a human box covers it. */
    private const COVERED_IOU = 0.5;

    public function __construct(
        private readonly ComponentIngestService $ingest,
        private readonly SegmentationEditService $edits,
    ) {}

    /**
     * Replace the sheet's staged boxes. An empty list (or one that changes nothing) clears them.
     *
     * @param  array<int, array{component_id: int|null, class_id: int, bbox: array{0: float, 1: float, 2: float, 3: float}}>  $boxes  validated
     */
    public function stage(ExtractJobImage $image, array $boxes, User $user): void
    {
        $components = $image->components()->get()->keyBy('component_id');

        $staged = [];
        foreach ($boxes as $box) {
            $component = $box['component_id'] === null ? null : $components->get($box['component_id']);

            if ($component !== null && $this->unchanged($component, $box)) {
                continue;
            }

            $staged[] = $box + ['by' => $user->user_id];
        }

        // Staging also settles a request that was lost (a stale `resegmenting`), so the id goes too.
        $waiting = in_array($image->review_status, ['needs_resegment', 'resegmenting'], true);
        $image->update([
            'pending_boxes' => $staged === [] ? null : $staged,
            'review_status' => $staged === [] ? ($waiting ? 'pending' : $image->review_status) : 'needs_resegment',
            'resegment_request_id' => null,
            'resegment_requested_at' => null,
            'resegment_error' => null,
        ]);
    }

    /**
     * Mark the sheets as in flight and queue the upload to Herbascan.
     *
     * @param  Collection<int, ExtractJobImage>  $images  sheets with staged boxes
     * @return string the request id the callback will carry
     */
    public function request(ExtractJob $job, Collection $images): string
    {
        $requestId = (string) Str::uuid();

        DB::transaction(function () use ($images, $requestId) {
            foreach ($images as $image) {
                $image->update([
                    'review_status' => 'resegmenting',
                    'resegment_request_id' => $requestId,
                    'resegment_requested_at' => now(),
                    'resegment_error' => null,
                ]);
            }
        });

        SubmitResegmentJob::dispatch($job->getKey(), $requestId);

        return $requestId;
    }

    /** Put a request's sheets back to needs_resegment with the reason; their boxes stay staged. */
    public function fail(ExtractJob $job, string $requestId, string $reason): void
    {
        $job->images()
            ->where('resegment_request_id', $requestId)
            ->where('review_status', 'resegmenting')
            ->update([
                'review_status' => 'needs_resegment',
                'resegment_request_id' => null,
                'resegment_requested_at' => null,
                'resegment_error' => Str::limit($reason, 500),
            ]);
    }

    /**
     * Herbascan finished (or failed) a request: merge the results into the sheets that carry its id.
     * Safe to replay: a sheet that was merged no longer carries the id, so a second call finds nothing.
     *
     * @param  string[]  $resultFiles  already filtered to Data/Components/*.json
     *
     * @throws \Throwable when a download fails, so the queue retries; sheets already merged are skipped then
     */
    public function apply(ExtractJob $job, string $requestId, bool $succeeded, array $resultFiles, ?string $error): void
    {
        $images = $job->images()
            ->where('resegment_request_id', $requestId)
            ->where('review_status', 'resegmenting')
            ->get();

        if ($images->isEmpty()) {
            return;
        }

        if (! $succeeded) {
            $this->fail($job, $requestId, $error ?: 'HerbaScan could not re-segment these boxes.');

            return;
        }

        $documents = [];
        foreach ($resultFiles as $file) {
            $document = $this->ingest->fetchDocument($job, $file);
            $image = is_array($document) ? $this->ingest->matchImage($images, (string) ($document['filename'] ?? '')) : null;
            if ($image !== null) {
                $documents[$image->image_id] = $document;
            }
        }

        foreach ($images as $image) {
            if (! isset($documents[$image->image_id])) {
                $this->failImage($image, 'HerbaScan returned no result for this sheet.');

                continue;
            }

            try {
                DB::transaction(fn () => $this->mergeImage($job, $image, $documents[$image->image_id]));
            } catch (\Throwable $e) {
                Log::error('SegmentationResegmentService: merge failed', [
                    'job_id' => $job->external_job_id,
                    'image_id' => $image->image_id,
                    'error' => $e->getMessage(),
                ]);
                $this->failImage($image, 'The result could not be applied, try again.');
            }
        }
    }

    private function failImage(ExtractJobImage $image, string $reason): void
    {
        $image->update([
            'review_status' => 'needs_resegment',
            'resegment_request_id' => null,
            'resegment_requested_at' => null,
            'resegment_error' => $reason,
        ]);
    }

    /**
     * @param  array<string, mixed>  $document
     */
    private function mergeImage(ExtractJob $job, ExtractJobImage $image, array $document): void
    {
        $framesAgree = (int) ($document['width'] ?? 0) === (int) $image->analysis_width
            && (int) ($document['height'] ?? 0) === (int) $image->analysis_height;
        if (! $framesAgree) {
            // Polygons from a different frame would land in the wrong place; keep what is there.
            $this->failImage($image, 'HerbaScan analysed the image at a different size, nothing was changed.');

            return;
        }

        $results = array_values(array_filter(
            $document['components'] ?? [],
            static fn ($component) => ComponentIngestService::componentRow($component) !== null,
        ));
        $components = $image->components()->get()->keyBy('component_id');
        $hasScale = $image->px_per_cm !== null;

        $taken = [];
        $covered = [];
        $failed = [];
        foreach ($image->pending_boxes ?? [] as $entry) {
            $old = $entry['component_id'] === null ? null : $components->get($entry['component_id']);
            if ($entry['component_id'] !== null && ($old === null || $old->status === 'deleted')) {
                continue; // deleted while the request was out: leave it deleted
            }

            $index = $this->matchingResult($results, $entry, $taken);
            if ($index === null) {
                $failed[] = $this->droppedEntry($entry, $document['dropped'] ?? []);

                continue;
            }
            $taken[] = $index;
            $covered[] = $entry['bbox'];

            $this->place($job, $image, $old, $results[$index], $entry, $hasScale);
        }

        $image->update([
            'review_status' => 'pending',
            'pending_boxes' => null,
            'resegment_request_id' => null,
            'resegment_requested_at' => null,
            'resegment_error' => null,
            'dropped_detections' => array_values([
                ...array_filter(
                    $image->dropped_detections ?? [],
                    fn ($dropped) => ! $this->overlapsAny($dropped['bbox_xyxy'] ?? null, $covered),
                ),
                ...$failed,
            ]),
        ]);
        SyncComponentCropsJob::queueFor($image->image_id);
    }

    /**
     * Write one result onto its component (or a new one) and keep the measurement row in step.
     *
     * @param  array<string, mixed>  $result
     * @param  array<string, mixed>  $entry
     */
    private function place(ExtractJob $job, ExtractJobImage $image, ?ExtractJobComponent $old, array $result, array $entry, bool $hasScale): void
    {
        $values = ComponentIngestService::componentRow($result);
        // Pixels are authoritative; cm follows the sheet's scale (which a reviewer may have set by
        // hand), not the one Herbascan detected on this run.
        foreach (['area_cm2' => ['area_px', 2], 'perimeter_cm' => ['perimeter_px', 1], 'long_cm' => ['long_px', 1], 'short_cm' => ['short_px', 1]] as $cm => [$px, $power]) {
            $values[$cm] = $this->edits->scaled($values[$px], $image->px_per_cm, $power);
        }
        $values = [...$values, 'source' => 'human', 'status' => 'edited', 'reviewed_by' => $entry['by'], 'reviewed_at' => now()];

        $rowName = $old?->leaf_name;
        $measured = $values['leaf_name'] !== null;

        if ($old !== null && $rowName !== null && ! $measured) {
            // Leaf -> something that is not measured. Its row cannot be deleted, so the old component
            // is retired as `deleted` (which hides the row everywhere) and a new one takes its place.
            $old->update(['status' => 'deleted', 'reviewed_by' => $entry['by'], 'reviewed_at' => now()]);
            $old = null;
        }

        $component = $old ?? new ExtractJobComponent(['image_id' => $image->image_id]);
        $component->fill($values)->save();

        if (! $measured) {
            return;
        }

        $row = $rowName === null ? null : PlantMeasurement::where('job_id', $job->getKey())->where('component_name', $rowName)->first();
        $identity = ['component_name' => $component->leaf_name, 'component_type' => $component->class_name];
        $row === null
            ? PlantMeasurement::create(['job_id' => $job->getKey(), ...$identity])
            : $row->update($identity);

        $this->edits->syncMeasurement($job, $component, $hasScale);
    }

    /**
     * The not-yet-used result for the box that was sent: same class, overlapping at least MATCH_IOU.
     *
     * @param  array<int, array<string, mixed>>  $results
     * @param  array<string, mixed>  $entry
     * @param  int[]  $taken
     */
    private function matchingResult(array $results, array $entry, array $taken): ?int
    {
        $best = null;
        $bestIou = self::MATCH_IOU;

        foreach ($results as $index => $result) {
            if (in_array($index, $taken, true) || (int) ($result['class_id'] ?? -1) !== (int) $entry['class_id']) {
                continue;
            }
            $iou = $this->iou($entry['bbox'], $result['bbox_xyxy'] ?? null);
            if ($iou >= $bestIou) {
                $best = $index;
                $bestIou = $iou;
            }
        }

        return $best;
    }

    /**
     * The "no mask" marker for a box SAM could not segment, with Herbascan's reason when it gave one.
     *
     * @param  array<string, mixed>  $entry
     * @param  array<int, array<string, mixed>>  $dropped  the result document's dropped list
     * @return array<string, mixed>
     */
    private function droppedEntry(array $entry, array $dropped): array
    {
        $reason = 'resegment_failed';
        foreach ($dropped as $item) {
            if (is_array($item) && $this->iou($entry['bbox'], $item['bbox_xyxy'] ?? null) >= self::MATCH_IOU) {
                $reason = (string) ($item['reason'] ?? $reason);
                break;
            }
        }

        return [
            'class_id' => $entry['class_id'],
            'class_name' => DigitisationController::PLANT_CLASSES[$entry['class_id']] ?? null,
            'bbox_xyxy' => $entry['bbox'],
            'detector_score' => null,
            'reason' => $reason,
        ];
    }

    /**
     * @param  array<int, float>|null  $box
     * @param  array<int, array<int, float>>  $others
     */
    private function overlapsAny(?array $box, array $others): bool
    {
        foreach ($others as $other) {
            if ($this->iou($box, $other) >= self::COVERED_IOU) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param  array<string, mixed>  $box  a staged box
     */
    private function unchanged(ExtractJobComponent $component, array $box): bool
    {
        $current = $component->bbox_xyxy;
        if ((int) $component->class_id !== (int) $box['class_id'] || ! is_array($current) || count($current) !== 4) {
            return false;
        }

        foreach ($box['bbox'] as $i => $value) {
            if (abs((float) $value - (float) $current[$i]) > 0.5) {
                return false;
            }
        }

        return true;
    }

    /**
     * Intersection over union of two [x1, y1, x2, y2] boxes; 0 when either is missing or malformed.
     *
     * @param  array<int, float>|null  $a
     * @param  array<int, float>|null  $b
     */
    private function iou(?array $a, ?array $b): float
    {
        if ($a === null || $b === null || count($a) !== 4 || count($b) !== 4) {
            return 0.0;
        }

        [$ax1, $ay1, $ax2, $ay2] = array_map('floatval', array_values($a));
        [$bx1, $by1, $bx2, $by2] = array_map('floatval', array_values($b));

        $width = min($ax2, $bx2) - max($ax1, $bx1);
        $height = min($ay2, $by2) - max($ay1, $by1);
        if ($width <= 0 || $height <= 0) {
            return 0.0;
        }

        $intersection = $width * $height;
        $union = ($ax2 - $ax1) * ($ay2 - $ay1) + ($bx2 - $bx1) * ($by2 - $by1) - $intersection;

        return $union > 0 ? $intersection / $union : 0.0;
    }
}
