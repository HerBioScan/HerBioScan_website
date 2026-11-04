<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class AnnotationBatch extends Model
{
    protected $table = 'annotation_batches';
    protected $primaryKey = 'batch_id';

    protected $fillable = [
        'name',
        'total_entries',
        'owner_id',
    ];

    public function owner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'owner_id', 'user_id');
    }

    public function annotations(): HasMany
    {
        return $this->hasMany(OcrAnnotation::class, 'batch_id', 'batch_id');
    }

    /**
     * Progress summary for the batch list; expects annotations_count and
     * saved_count to be loaded (see summariesFor()).
     */
    public function toSummary(): array
    {
        return [
            'id'        => $this->batch_id,
            'name'      => $this->name,
            'total'     => $this->total_entries,
            'uploaded'  => $this->annotations_count,
            'saved'     => $this->saved_count,
            'createdAt' => $this->created_at?->format('d/m/Y H:i'),
        ];
    }

    /**
     * Every batch owned by the given user (every batch when null), newest first, as summaries.
     */
    public static function summariesFor(?int $ownerId): array
    {
        /** @var Collection<int, AnnotationBatch> $batches */
        $batches = static::query()
            ->when($ownerId !== null, fn ($query) => $query->where('owner_id', $ownerId))
            ->withCount([
                'annotations',
                'annotations as saved_count' => fn ($query) => $query->where('status', 'saved'),
            ])
            ->latest()
            ->get();

        return $batches->map(fn (AnnotationBatch $batch) => $batch->toSummary())->all();
    }
}
