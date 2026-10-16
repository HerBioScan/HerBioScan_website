<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ExtractJobComponent extends Model
{
    protected $table = 'extract_job_components';

    protected $primaryKey = 'component_id';

    protected $fillable = [
        'image_id',
        'class_id',
        'class_name',
        'bbox_xyxy',
        'polygon',
        'detector_score',
        'segmentation_score',
        'leaf_name',
        'area_px',
        'perimeter_px',
        'long_px',
        'short_px',
        'aspect_ratio',
        'rotate_angle',
        'area_cm2',
        'perimeter_cm',
        'long_cm',
        'short_cm',
        'source',
        'status',
        'reviewed_by',
        'reviewed_at',
    ];

    // Postgres's PDO driver returns `double` columns as PHP strings; without
    // these casts they serialise as JSON strings (see PlantMeasurement).
    protected $casts = [
        'bbox_xyxy' => 'array',
        'polygon' => 'array',
        'detector_score' => 'float',
        'segmentation_score' => 'float',
        'area_px' => 'float',
        'perimeter_px' => 'float',
        'long_px' => 'float',
        'short_px' => 'float',
        'aspect_ratio' => 'float',
        'rotate_angle' => 'float',
        'area_cm2' => 'float',
        'perimeter_cm' => 'float',
        'long_cm' => 'float',
        'short_cm' => 'float',
        'reviewed_at' => 'datetime',
    ];

    public function image(): BelongsTo
    {
        return $this->belongsTo(ExtractJobImage::class, 'image_id', 'image_id');
    }
}
