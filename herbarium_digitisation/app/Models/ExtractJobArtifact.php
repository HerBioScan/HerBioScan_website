<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ExtractJobArtifact extends Model
{
    protected $table = 'extract_job_artifacts';
    protected $primaryKey = 'artifact_id';

    protected $fillable = [
        'job_id',
        'source_path',
        'source_path_hash',
        'kind',
        'media_type',
        'extension',
        'mime_type',
        'source_size_bytes',
        'storage_disk',
        'storage_path',
        'stored_size_bytes',
        'storage_status',
        'storage_error',
    ];

    protected $casts = [
        'source_size_bytes' => 'integer',
        'stored_size_bytes' => 'integer',
    ];

    protected static function booted(): void
    {
        static::saving(function (self $artifact): void {
            $artifact->source_path_hash = hash('sha256', (string) $artifact->source_path);
        });
    }

    public function job(): BelongsTo
    {
        return $this->belongsTo(ExtractJob::class, 'job_id', 'job_id');
    }

    public function isStored(): bool
    {
        return $this->storage_status === 'stored'
            && is_string($this->storage_disk)
            && $this->storage_disk !== ''
            && is_string($this->storage_path)
            && $this->storage_path !== '';
    }
}
