<?php

namespace App\Models;

use App\Concerns\SignsS3Urls;
use Illuminate\Database\Eloquent\Casts\Attribute;
use Illuminate\Database\Eloquent\Model;
use App\Models\User;

class IdentificationRequest extends Model
{
    use SignsS3Urls;

    protected $fillable = [
        'user_id',
        'is_shared',
        'image_path',
        'status',
        'predicted_species',
        'confidence',
        'heatmap_path',
        'error_message',
        'is_corrected',
        'corrected_species',
        'correction_note',
        'corrected_by',
        'corrected_at'
    ];

    protected $casts = [
        'is_shared' => 'boolean',
    ];

    /** Senior botanists see every request, juniors their own, anyone else none (RBAC matrix). */
    public function scopeVisibleTo($query, User $user)
    {
        if (! $user->isBotanist()) {
            return $query->whereRaw('1 = 0');
        }

        return $user->canViewSharedJobs() ? $query : $query->where('user_id', $user->getKey());
    }

    /**
     * Include virtual URL attributes when converting model to JSON / Array
     */
    protected $appends = [
        'image_url',
        'heatmap_url',
        'is_stuck',
    ];

    /**
     * A pending/processing job is considered stuck if it hasn't been
     * updated in a while — most commonly because no queue worker is
     * running to pick it up (see ProcessIdentificationJob).
     */
    private const STUCK_AFTER_MINUTES = 3;

    public function predictions()
    {
        return $this->hasMany(IdentificationPrediction::class);
    }

    public function user()
    {
        return $this->belongsTo(User::class, 'user_id', 'user_id');
    }

    /**
     * Accessor for full image URL from SeaweedFS
     */
    protected function imageUrl(): Attribute
    {
        return Attribute::make(
            get: function () {
                if (!$this->image_path) {
                    return null;
                }

                return $this->signedUrl($this->image_path);
            }
        );
    }

    /**
     * Accessor for full heatmap URL from SeaweedFS
     */
    protected function heatmapUrl(): Attribute
    {
        return Attribute::make(
            get: function () {
                if (!$this->heatmap_path) {
                    return null;
                }

                return $this->signedUrl($this->heatmap_path);
            }
        );
    }

    /**
     * True when the job is still pending/processing but hasn't been
     * touched in STUCK_AFTER_MINUTES — a strong signal that no queue
     * worker ever picked it up (or it died mid-run).
     */
    protected function isStuck(): Attribute
    {
        return Attribute::make(
            get: fn () => in_array($this->status, ['pending', 'processing'], true)
                && $this->updated_at !== null
                && $this->updated_at->lt(now()->subMinutes(self::STUCK_AFTER_MINUTES))
        );
    }
}