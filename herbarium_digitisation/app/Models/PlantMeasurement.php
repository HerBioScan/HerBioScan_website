<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PlantMeasurement extends Model
{
    protected $table      = 'plant_measurements';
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
     * @param  \Illuminate\Database\Eloquent\Builder|\Illuminate\Database\Query\Builder  $query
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

    public function extractJob(): BelongsTo
    {
        return $this->belongsTo(ExtractJob::class, 'job_id', 'job_id');
    }
}
