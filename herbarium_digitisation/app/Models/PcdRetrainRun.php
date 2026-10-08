<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PcdRetrainRun extends Model
{
    protected $fillable = [
        'external_run_id',
        'status',
        'triggered_by',
        'promoted_by',
        'epochs',
        'step',
        'progress',
        'dataset_export_summary',
        'dataset_image_ids',
        'baseline_metrics',
        'candidate_metrics',
        'baseline_weights_sha256',
        'candidate_weights_path',
        'error_message',
        'dataset_image_count_at_trigger',
        'queued_at',
        'started_at',
        'completed_at',
        'failed_at',
        'promoted_at',
        'discarded_at',
    ];

    // A pending run this old means the queue worker isn't picking it up; an
    // in-flight run silent this long means Herbascan likely died.
    public const PENDING_STUCK_MINUTES = 2;

    public const STALE_MINUTES = 15;

    protected $casts = [
        'progress' => 'array',
        'dataset_image_ids' => 'array',
        'dataset_export_summary' => 'array',
        'baseline_metrics' => 'array',
        'candidate_metrics' => 'array',
        'queued_at' => 'datetime',
        'started_at' => 'datetime',
        'completed_at' => 'datetime',
        'failed_at' => 'datetime',
        'promoted_at' => 'datetime',
        'discarded_at' => 'datetime',
    ];

    public function triggeredBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'triggered_by', 'user_id');
    }

    public function promotedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'promoted_by', 'user_id');
    }

    public function isTerminal(): bool
    {
        return in_array($this->status, ['failed', 'promoted', 'discarded'], true);
    }

    /**
     * 'worker' = pending too long (queue worker likely down);
     * 'stale' = accepted/running with no update for too long.
     */
    public function stuckReason(): ?string
    {
        if ($this->status === 'pending' && $this->created_at?->lt(now()->subMinutes(self::PENDING_STUCK_MINUTES))) {
            return 'worker';
        }

        if (in_array($this->status, ['accepted', 'running'], true)
            && $this->updated_at?->lt(now()->subMinutes(self::STALE_MINUTES))) {
            return 'stale';
        }

        return null;
    }
}
