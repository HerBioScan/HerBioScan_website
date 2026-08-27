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

    public function extractJob(): BelongsTo
    {
        return $this->belongsTo(ExtractJob::class, 'job_id', 'job_id');
    }
}
