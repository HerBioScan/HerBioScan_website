<?php

namespace App\Models;

use App\Support\ResilientCache;
use Database\Factories\HerbariumSheetsFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class HerbariumSheets extends Model
{
    /** @use HasFactory<HerbariumSheetsFactory> */
    use HasFactory;

    public const MAP_CACHE_KEY = 'map.specimens';

    protected $table = 'herbarium_sheets';

    protected $primaryKey = 'sheet_id';

    protected $fillable = ['family_name', 'scientific_name', 'identified_as', 'collector_name', 'locality', 'country', 'habitat', 'plant_description', 'sheet_image_path', 'sheet_thumbnail_path', 'sheet_original_path', 'sheet_uncorrected_path', 'latitude', 'longitude', 'plant_id', 'institution_id', 'institution_name', 'collection_date', 'collection_date_precision', 'modified_date', 'source_image_id', 'gbif_id', 'coordinates_approximate', 'genus', 'region', 'elevation', 'coordinates', 'vernacular_name', 'last_annotated_at', 'last_annotated_by'];

    protected $casts = [
        'collection_date' => 'datetime',
        'modified_date' => 'datetime',
        'last_annotated_at' => 'datetime',
        'coordinates_approximate' => 'boolean',
    ];

    public function sourceImage(): BelongsTo
    {
        return $this->belongsTo(ExtractJobImage::class, 'source_image_id', 'image_id');
    }

    public function edits(): HasMany
    {
        return $this->hasMany(HerbariumSheetEdit::class, 'sheet_id', 'sheet_id');
    }

    public function lastAnnotatedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'last_annotated_by', 'user_id');
    }

    /**
     * Called from every write path that touches a sheet's map-visible fields
     * (publish, remove, manual edit) so MapController's cached response never
     * outlives an actual change - the cache's own TTL is just a safety net
     * for a write path this misses, not the primary invalidation mechanism.
     */
    public static function forgetMapCache(): void
    {
        ResilientCache::forget(self::MAP_CACHE_KEY);
    }
}
