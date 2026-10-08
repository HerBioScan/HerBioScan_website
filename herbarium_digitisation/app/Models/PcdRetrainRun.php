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
        'dataset_export_summary',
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

    protected $casts = [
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
}
