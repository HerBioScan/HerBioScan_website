<?php

namespace App\Services;

use App\Models\ExtractJob;
use App\Models\ExtractJobComponent;
use App\Jobs\SyncComponentCropsJob;
use App\Models\ExtractJobImage;
use App\Models\PlantMeasurement;
use App\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * The changes a reviewer makes to a sheet's segmentation. Pixel geometry on the component is the
 * truth; cm values and the job's plant_measurements row are derived from it and the sheet scale.
 *
 * plant_measurements rows are only ever updated in place here, never inserted or deleted:
 * DigitisationController::outputs() pairs each row with callback_payload by position.
 */
class SegmentationEditService
{
    public function __construct(private readonly HerbascanService $herbascan) {}

    public function accept(ExtractJobImage $image, User $user): void
    {
        DB::transaction(function () use ($image, $user) {
            // Only untouched components: an edited or deleted one already carries a decision.
            $image->components()->where('status', 'pending')->update([
                'status' => 'confirmed',
                'reviewed_by' => $user->user_id,
                'reviewed_at' => now(),
            ]);
            $image->update(['review_status' => 'confirmed', 'reviewed_by' => $user->user_id, 'reviewed_at' => now()]);
        });
    }

    public function reopen(ExtractJobImage $image): void
    {
        DB::transaction(function () use ($image) {
            $image->components()->where('status', 'confirmed')->update([
                'status' => 'pending',
                'reviewed_by' => null,
                'reviewed_at' => null,
            ]);
            $image->update(['review_status' => 'pending', 'reviewed_by' => null, 'reviewed_at' => null]);
        });
    }

    public function delete(ExtractJobComponent $component, User $user): void
    {
        $component->update(['status' => 'deleted', 'reviewed_by' => $user->user_id, 'reviewed_at' => now()]);
        SyncComponentCropsJob::queueFor($component->image_id);
    }

    /**
     * A hand-drawn outline comes back as `edited`. A model one comes back `pending`, or `confirmed`
     * when its sheet is already confirmed, so the sheet and its rows do not disagree.
     */
    public function restore(ExtractJobComponent $component, User $user): void
    {
        $status = $component->source === 'human'
            ? 'edited'
            : ($component->image->review_status === 'confirmed' ? 'confirmed' : 'pending');

        $component->update([
            'status' => $status,
            'reviewed_by' => $status === 'pending' ? null : $user->user_id,
            'reviewed_at' => $status === 'pending' ? null : now(),
        ]);
        SyncComponentCropsJob::queueFor($component->image_id);
    }

    /**
     * Replace a component's outline. Herbascan measures it first (outside the transaction, it is a
     * network call); only then is anything written.
     *
     * @param  array<int, array{0: float, 1: float}>  $polygon  already validated, in the analysed frame
     *
     * @throws \RuntimeException from HerbascanService::measure (code 422 or 502)
     */
    public function savePolygon(ExtractJob $job, ExtractJobImage $image, ExtractJobComponent $component, array $polygon, User $user): void
    {
        $geometry = $this->herbascan->measure($polygon, $image->px_per_cm);

        DB::transaction(function () use ($job, $image, $component, $polygon, $user, $geometry) {
            $component->update([
                'polygon' => $polygon,
                'area_px' => $geometry['area_px'] ?? null,
                'perimeter_px' => $geometry['perimeter_px'] ?? null,
                'long_px' => $geometry['long_px'] ?? null,
                'short_px' => $geometry['short_px'] ?? null,
                'aspect_ratio' => $geometry['aspect_ratio'] ?? null,
                'rotate_angle' => $geometry['rotate_angle'] ?? null,
                'area_cm2' => $geometry['area_cm2'] ?? null,
                'perimeter_cm' => $geometry['perimeter_cm'] ?? null,
                'long_cm' => $geometry['long_cm'] ?? null,
                'short_cm' => $geometry['short_cm'] ?? null,
                'source' => 'human',
                'status' => 'edited',
                'reviewed_by' => $user->user_id,
                'reviewed_at' => now(),
            ]);
            $this->syncMeasurement($job, $component, $image->px_per_cm !== null);
        });
        SyncComponentCropsJob::queueFor($image->image_id);
    }

    /**
     * Set the sheet's scale (null = no scale) and recompute every cm value from the stored pixels.
     * No Herbascan call: cm = px / s, area / s².
     */
    public function setScale(ExtractJob $job, ExtractJobImage $image, ?float $pxPerCm, string $source): void
    {
        DB::transaction(function () use ($job, $image, $pxPerCm, $source) {
            $image->update(['px_per_cm' => $pxPerCm, 'px_per_cm_source' => $pxPerCm === null ? null : $source]);

            foreach ($image->components()->get() as $component) {
                $component->update([
                    'area_cm2' => $this->scaled($component->area_px, $pxPerCm, 2),
                    'perimeter_cm' => $this->scaled($component->perimeter_px, $pxPerCm, 1),
                    'long_cm' => $this->scaled($component->long_px, $pxPerCm, 1),
                    'short_cm' => $this->scaled($component->short_px, $pxPerCm, 1),
                ]);
                $this->syncMeasurement($job, $component, $pxPerCm !== null);
            }
        });
    }

    /** Back to what the ruler gave (or to no scale when no ruler was found). */
    public function resetScale(ExtractJob $job, ExtractJobImage $image): void
    {
        $detected = $image->px_per_cm_detected;
        $this->setScale($job, $image, $detected, 'ruler');
    }

    public function scaled(?float $pixels, ?float $pxPerCm, int $power): ?float
    {
        return $pixels === null || $pxPerCm === null ? null : $pixels / ($pxPerCm ** $power);
    }

    /**
     * Write a component's numbers into its measurement row: cm when the sheet has a scale, pixels
     * otherwise (the convention of HerbaScan's own CSV). Matched by leaf name within the job; a
     * component without a leaf name has no row. `units` and `conversion_factor` are left alone.
     */
    public function syncMeasurement(ExtractJob $job, ExtractJobComponent $component, bool $hasScale): void
    {
        if ($component->leaf_name === null) {
            return;
        }

        $values = $hasScale
            ? [$component->area_cm2, $component->perimeter_cm, $component->long_cm, $component->short_cm]
            : [$component->area_px, $component->perimeter_px, $component->long_px, $component->short_px];

        PlantMeasurement::where('job_id', $job->getKey())
            ->where('component_name', $component->leaf_name)
            ->update([
                'area' => $values[0],
                'perimeter' => $values[1],
                'bbox_min_long_side' => $values[2],
                'bbox_min_short_side' => $values[3],
                'aspect_ratio' => $component->aspect_ratio === null ? null : (string) $component->aspect_ratio,
            ]);
    }
}
