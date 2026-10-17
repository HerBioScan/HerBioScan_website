<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class ExtractJobImage extends Model
{
    protected $table = 'extract_job_images';
    protected $primaryKey = 'image_id';

    protected $fillable = [
        'job_id',
        'original_filename',
        'stored_path',
        'thumbnail_path',
        'mime_type',
        'file_size',
        'width',
        'height',
        'exif_orientation',
        'normalized_rotation',
        'manual_rotation',
        'iqc_status',
        'iqc_decision',
        'iqc_reasons',
        'iqc_metrics',
        'iqc_payload',
        'iqc_checked_at',
        'accepted_for_submission',
        'user_override_decision',
        'cc_status',
        'cc_decision',
        'cc_reasons',
        'cc_metrics',
        'cc_payload',
        'cc_checked_at',
        'corrected_path',
        'detections_payload',
        'pcd_resumed_at',
        'ocr_status',
        'ocr_payload',
        'ocr_text',
        'ner_output',
        'ocr_llm_verified',
        'llm_corrected_text',
        'ocr_processed_at',
        'resolved_latitude',
        'resolved_longitude',
        'resolved_location_source',
        'review_status',
        'px_per_cm',
        'px_per_cm_source',
        'px_per_cm_detected',
        'analysis_width',
        'analysis_height',
        'dropped_detections',
        'components_imported_at',
        'reviewed_by',
        'reviewed_at',
    ];

    protected $casts = [
        'manual_rotation' => 'integer',
        'iqc_reasons' => 'array',
        'iqc_metrics' => 'array',
        'iqc_payload' => 'array',
        'iqc_checked_at' => 'datetime',
        'accepted_for_submission' => 'boolean',
        'cc_reasons' => 'array',
        'cc_metrics' => 'array',
        'cc_payload' => 'array',
        'cc_checked_at' => 'datetime',
        'detections_payload' => 'array',
        'pcd_resumed_at' => 'datetime',
        'ocr_payload' => 'array',
        'ner_output' => 'array',
        'ocr_llm_verified' => 'array',
        'ocr_processed_at' => 'datetime',
        'px_per_cm' => 'float',
        'px_per_cm_detected' => 'float',
        'dropped_detections' => 'array',
        'components_imported_at' => 'datetime',
        'reviewed_at' => 'datetime',
    ];

    public function effectiveRotation(): int
    {
        return $this->manual_rotation ?? $this->normalized_rotation ?? 0;
    }

    public function effectivelyAccepted(): bool
    {
        if ($this->user_override_decision === 'reject') return false;
        if ($this->user_override_decision === 'accept') return true;
        return (bool) $this->accepted_for_submission;
    }

    public function job(): BelongsTo
    {
        return $this->belongsTo(ExtractJob::class, 'job_id', 'job_id');
    }

    public function components(): HasMany
    {
        return $this->hasMany(ExtractJobComponent::class, 'image_id', 'image_id');
    }

    public function reviewer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reviewed_by', 'user_id');
    }

    public function pcdImage(): HasOne
    {
        return $this->hasOne(PcdImage::class, 'source_extract_job_image_id', 'image_id');
    }

    public function herbariumSheet(): HasOne
    {
        return $this->hasOne(HerbariumSheets::class, 'source_image_id', 'image_id');
    }
}
