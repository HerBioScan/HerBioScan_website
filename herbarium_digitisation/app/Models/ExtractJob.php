<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class ExtractJob extends Model
{
    protected $table = 'extract_jobs';

    protected $primaryKey = 'job_id';

    protected $fillable = [
        'job_name',
        'external_job_id',
        'status',
        'iqc_status',
        'ocr_status',
        'ocr_progress_step',
        'ocr_error_message',
        'progress_step',
        'result_files',
        'output_path',
        'error_message',
        'iqc_summary',
        'config_overrides',
        'callback_payload',
        'user_id',
        'success',
        'accepted_images_count',
        'rejected_images_count',
        'iqc_started_at',
        'iqc_completed_at',
        'iqc_failed_at',
        'cc_status',
        'corrected_images_count',
        'skipped_images_count',
        'failed_images_count',
        'cc_summary',
        'cc_started_at',
        'cc_completed_at',
        'cc_failed_at',
        'ocr_started_at',
        'ocr_completed_at',
        'ocr_failed_at',
        'accepted_at',
        'started_at',
        'completed_at',
        'failed_at',
        'results_imported_at',
    ];

    protected $casts = [
        'result_files' => 'array',
        'iqc_summary' => 'array',
        'config_overrides' => 'array',
        'callback_payload' => 'array',
        'accepted_images_count' => 'integer',
        'rejected_images_count' => 'integer',
        'iqc_started_at' => 'datetime',
        'iqc_completed_at' => 'datetime',
        'iqc_failed_at' => 'datetime',
        'cc_summary' => 'array',
        'corrected_images_count' => 'integer',
        'skipped_images_count' => 'integer',
        'failed_images_count' => 'integer',
        'cc_started_at' => 'datetime',
        'cc_completed_at' => 'datetime',
        'cc_failed_at' => 'datetime',
        'ocr_started_at' => 'datetime',
        'ocr_completed_at' => 'datetime',
        'ocr_failed_at' => 'datetime',
        'accepted_at' => 'datetime',
        'started_at' => 'datetime',
        'completed_at' => 'datetime',
        'failed_at' => 'datetime',
        'results_imported_at' => 'datetime',
    ];

    // ─── Relationships ────────────────────────────────────────────────────────

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id', 'user_id');
    }

    public function measurements(): HasMany
    {
        return $this->hasMany(PlantMeasurement::class, 'job_id', 'job_id');
    }

    public function images(): HasMany
    {
        return $this->hasMany(ExtractJobImage::class, 'job_id', 'job_id');
    }

    public function artifacts(): HasMany
    {
        return $this->hasMany(ExtractJobArtifact::class, 'job_id', 'job_id');
    }

    // ─── Status helpers ───────────────────────────────────────────────────────

    /**
     * Drop every ingested segmentation component and reopen ingest for this job's
     * sheets. A retry restarts the HerbaScan stage, so its new run supersedes
     * whatever an earlier run produced.
     */
    public function resetSegmentationComponents(): void
    {
        ExtractJobComponent::whereIn('image_id', $this->images()->select('image_id'))->delete();

        $this->images()->update([
            'review_status' => null,
            'px_per_cm' => null,
            'px_per_cm_source' => null,
            'px_per_cm_detected' => null,
            'analysis_width' => null,
            'analysis_height' => null,
            'dropped_detections' => null,
            'components_imported_at' => null,
            'pending_boxes' => null,
            'resegment_request_id' => null,
            'resegment_requested_at' => null,
            'resegment_error' => null,
            'reviewed_by' => null,
            'reviewed_at' => null,
        ]);
    }

    /**
     * True once a person has touched the segmentation (any component beyond `pending`, a manual
     * scale, or box corrections waiting for or undergoing a re-segment). Re-importing measurements from HerbaScan would overwrite those edits, so callers that
     * delete-and-reinsert plant_measurements must skip when this is true.
     */
    public function hasReviewEdits(): bool
    {
        return ExtractJobComponent::whereIn('image_id', $this->images()->select('image_id'))
            ->where('status', '!=', 'pending')
            ->exists()
            || $this->images()->where('px_per_cm_source', 'manual')->exists()
            || $this->images()->whereIn('review_status', ['needs_resegment', 'resegmenting'])->exists();
    }

    /**
     * Jobs the user may see: all of them, except for users who can't view shared
     * work (junior botanists), who only see jobs they own.
     */
    public function scopeVisibleTo($query, ?User $user)
    {
        if ($user === null || ! $user->isBotanist()) {
            return $query->whereRaw('1 = 0');
        }

        return $user->canViewSharedJobs()
            ? $query
            : $query->where($this->getTable().'.user_id', $user->user_id);
    }

    /**
     * Any signed-in user can read a job, except junior botanists, who can only
     * read their own. There is no guest access.
     */
    public function isViewableBy(?User $user): bool
    {
        if ($user === null || ! $user->isBotanist()) {
            return false;
        }

        return $user->canViewSharedJobs()
            || ($this->user_id !== null && (int) $this->user_id === (int) $user->user_id);
    }

    /** Same reach as reading (RBAC matrix): a senior botanist any job, a junior their own, admins none. */
    public function isEditableBy(?User $user): bool
    {
        return $this->isViewableBy($user);
    }

    public function isTerminal(): bool
    {
        return in_array($this->status, ['completed', 'failed'], true);
    }

    public function canImportResults(): bool
    {
        return $this->status === 'completed' && ! empty($this->result_files);
    }

    public function hasImportedResults(): bool
    {
        return $this->results_imported_at !== null;
    }

    /**
     * Whether every accepted image in this job has been confirmed into
     * herbarium_sheets - i.e. a botanist has reviewed and saved its OCR'd
     * details (DigitisationController::saveImageDetails ->
     * HerbariumSheetIngestionService::publishFromImage). This is what the job
     * list's "Finished — Saved" badge means; it's a different signal from
     * hasImportedResults() above, which tracks HerbaScan's own measurement
     * import and isn't something this app's UI ever triggers.
     */
    public function hasPublishedSheets(): bool
    {
        $acceptedImageIds = $this->images()
            ->where('accepted_for_submission', true)
            ->pluck('image_id');

        if ($acceptedImageIds->isEmpty()) {
            return false;
        }

        return HerbariumSheets::whereIn('source_image_id', $acceptedImageIds)->count()
            === $acceptedImageIds->count();
    }

    /** Sheets still waiting on (or in the middle of) a segmentation review. */
    public const UNREVIEWED_STATUSES = ['pending', 'needs_resegment', 'resegmenting'];

    public function unreviewedSheetCount(): int
    {
        return $this->images()->whereIn('review_status', self::UNREVIEWED_STATUSES)->count();
    }
}
