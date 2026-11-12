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
        'upright_path',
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
        'pending_boxes',
        'resegment_request_id',
        'resegment_requested_at',
        'resegment_error',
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
        'ocr_payload' => 'array',
        'ner_output' => 'array',
        'ocr_llm_verified' => 'array',
        'ocr_processed_at' => 'datetime',
        'px_per_cm' => 'float',
        'px_per_cm_detected' => 'float',
        'dropped_detections' => 'array',
        'components_imported_at' => 'datetime',
        'pending_boxes' => 'array',
        'resegment_requested_at' => 'datetime',
        'reviewed_at' => 'datetime',
    ];

    /**
     * A re-segment that has not reported back for this long is treated as lost (Herbascan
     * restarted, callback never delivered), so the sheet is not stuck. The allowance is the
     * model load plus time per sheet in the request. A full run measured ~30 s a sheet (894.9 s for
     * 30 images, start-up included) and a re-segment does less per sheet, so 2 minutes is generous,
     * which it has to be because requests queue behind each other. A late callback for a lost request
     * finds no sheet carrying its id and is ignored.
     */
    public const RESEGMENT_STALE_BASE_MINUTES = 20;

    public const RESEGMENT_STALE_PER_SHEET_MINUTES = 2;

    /** True while a re-segment is in flight and has not gone stale; edits to the sheet wait for it. */
    public function isResegmenting(): bool
    {
        if ($this->review_status !== 'resegmenting' || $this->resegment_requested_at === null || $this->resegment_request_id === null) {
            return false;
        }

        $sheets = max(1, static::where('job_id', $this->job_id)->where('resegment_request_id', $this->resegment_request_id)->count());
        $minutes = self::RESEGMENT_STALE_BASE_MINUTES + self::RESEGMENT_STALE_PER_SHEET_MINUTES * $sheets;

        return $this->resegment_requested_at->gt(now()->subMinutes($minutes));
    }

    /**
     * The user's clockwise turn on top of the EXIF-corrected image. EXIF itself is not added here:
     * browsers, thumbnails and OpenCV already apply it, so adding normalized_rotation would turn it twice.
     */
    public function effectiveRotation(): int
    {
        return $this->manual_rotation ?? 0;
    }

    /** The file the pipeline analysed: the baked upright copy when one was made, else the original. */
    public function analysedPath(): string
    {
        return $this->upright_path ?? $this->stored_path;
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

    public function herbariumSheet(): HasOne
    {
        return $this->hasOne(HerbariumSheets::class, 'source_image_id', 'image_id');
    }
}
