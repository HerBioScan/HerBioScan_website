<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\DB;

class PlantMeasurement extends Model
{
    protected $table = 'plant_measurements';

    protected $primaryKey = 'measurement_id';

    protected $fillable = [
        'job_id',
        'component_name',
        'component_type',
        'perimeter',
        'area',
        'bbox_min_long_side',
        'bbox_min_short_side',
        'units',
        'conversion_factor',
        'aspect_ratio',
    ];

    // Postgres's PDO driver returns `double` columns as PHP strings; without
    // these casts, response()->json() serializes them as JSON strings, and
    // the frontend's formatNumber() (which requires typeof value === 'number')
    // silently renders them blank.
    protected $casts = [
        'perimeter' => 'float',
        'area' => 'float',
        'bbox_min_long_side' => 'float',
        'bbox_min_short_side' => 'float',
        'units' => 'float',
        'conversion_factor' => 'float',
    ];

    /**
     * Hide the rows of components a reviewer deleted on the segmentation review page. The rows
     * themselves are never deleted (outputs() pairs them with callback_payload by position), so
     * every reader goes through this one filter. Works on Eloquent and query builders alike.
     *
     * @param  Builder|\Illuminate\Database\Query\Builder  $query
     * @param  string  $table  the name or alias the query uses for plant_measurements
     */
    public static function withoutDeletedComponents($query, string $table = 'plant_measurements')
    {
        return $query->whereNotExists(function ($sub) use ($table) {
            $sub->selectRaw('1')
                ->from('extract_job_components as ejc')
                ->join('extract_job_images as ejci', 'ejci.image_id', '=', 'ejc.image_id')
                ->whereColumn('ejci.job_id', "{$table}.job_id")
                ->whereColumn('ejc.leaf_name', "{$table}.component_name")
                ->where('ejc.status', 'deleted');
        });
    }

    /**
     * Set component_type from the pipeline class (extract_job_components.class_name) on every
     * measurement that has none. A measurement and its component share a name within one job
     * (plant_measurements.component_name = extract_job_components.leaf_name), the same join
     * DigitisationController::outputs() uses. Only fills NULLs, so it is safe to run repeatedly.
     *
     * @param  int|null  $jobId  limit to one job; null = every job (used by the backfill migration)
     * @return int the number of measurements updated
     */
    public static function fillComponentTypes(?int $jobId = null): int
    {
        $scope = $jobId !== null ? 'AND pm.job_id = ?' : '';

        return DB::affectingStatement("
            UPDATE plant_measurements pm
            SET component_type = c.class_name
            FROM (
                SELECT DISTINCT ON (eji.job_id, ejc.leaf_name) eji.job_id, ejc.leaf_name, ejc.class_name
                FROM extract_job_components ejc
                JOIN extract_job_images eji ON eji.image_id = ejc.image_id
                WHERE ejc.leaf_name IS NOT NULL AND ejc.class_name IS NOT NULL
                ORDER BY eji.job_id, ejc.leaf_name, ejc.component_id DESC
            ) c
            WHERE pm.component_type IS NULL
              AND pm.job_id = c.job_id
              AND pm.component_name = c.leaf_name
              {$scope}
        ", $jobId !== null ? [$jobId] : []);
    }

    public function extractJob(): BelongsTo
    {
        return $this->belongsTo(ExtractJob::class, 'job_id', 'job_id');
    }
}
