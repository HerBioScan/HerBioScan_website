<?php

namespace App\Models;

use App\Concerns\SignsS3Urls;
use App\Support\ResilientCache;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class SpeciesDistributionModel extends Model
{
    use SignsS3Urls;

    public const INDEX_CACHE_KEY = 'sdm.index';

    protected $table = 'species_distribution_models';

    protected $fillable = [
        'plant_id',
        'species_slug',
        'species_binomial',
        'bounds',
        'occurrence_points',
        'continuous_tif_path',
        'binary_tss_tif_path',
        'binary_roc_tif_path',
        'uncertainty_tif_path',
        'ensemble_auc',
        'ensemble_tss',
        'metrics',
        'model_generated_at',
    ];

    protected $casts = [
        'bounds' => 'array',
        'occurrence_points' => 'array',
        'metrics' => 'array',
        'ensemble_auc' => 'float',
        'ensemble_tss' => 'float',
        'model_generated_at' => 'datetime',
    ];

    public function plantSpecies(): BelongsTo
    {
        return $this->belongsTo(PlantSpecies::class, 'plant_id', 'plant_id');
    }

    public function futureProjections(): HasMany
    {
        return $this->hasMany(SpeciesFutureProjection::class);
    }

    /**
     * Reduces a scientific name to its binomial (genus + specific epithet),
     * dropping any trailing taxonomic authority/rank tokens -- e.g.
     * "Dipterocarpus oblongifolius Blume" -> "dipterocarpus oblongifolius".
     * Mirrors the tokenization rule already used client-side in
     * resources/js/lib/formatScientificName.tsx (first two whitespace
     * tokens = binomial), so both sides of the match agree.
     */
    public static function toBinomial(string $scientificName): string
    {
        $parts = preg_split('/\s+/', trim($scientificName));

        return strtolower(implode(' ', array_slice($parts, 0, 2)));
    }

    /**
     * Finds the plant_species row whose scientific name reduces to the
     * given binomial (case-insensitive). Returns null if none match --
     * callers should tolerate this rather than fail (see sdm:publish).
     */
    public static function findPlantForBinomial(string $binomial): ?PlantSpecies
    {
        $needle = strtolower(trim($binomial));

        return PlantSpecies::query()
            ->get()
            ->first(fn (PlantSpecies $plant) => static::toBinomial((string) $plant->scientific_name) === $needle);
    }

    /**
     * Shapes this model into the payload SuitabilityMapLayer expects on the
     * frontend, with storage paths converted to short-lived signed URLs.
     * Shared by SpeciesDistributionController and DetailsController so both
     * surfaces (dedicated page and specimen-detail inset) get the same
     * signing treatment rather than the raw model (which would otherwise
     * leak un-signed S3 keys straight to the client).
     */
    public function toDistributionPayload(string $disk): array
    {
        // Shared, cached signing (SignsS3Urls, backed by ResilientCache) -
        // same treatment MapController's image URLs get, rather than a raw
        // Storage::temporaryUrl() call recomputed every time this method
        // runs uncached (previously the only thing on the SDM side not
        // going through that shared helper).
        $signedUrl = fn (?string $path) => $path ? $this->signedUrl($path, 15, $disk) : null;

        return [
            'bounds' => $this->bounds,
            'occurrencePoints' => $this->occurrence_points,
            'metrics' => $this->metrics,
            'ensembleAuc' => $this->ensemble_auc,
            'ensembleTss' => $this->ensemble_tss,
            'urls' => [
                'tif' => [
                    'continuous' => $signedUrl($this->continuous_tif_path),
                    'binaryTss' => $signedUrl($this->binary_tss_tif_path),
                    'binaryRoc' => $signedUrl($this->binary_roc_tif_path),
                    'uncertainty' => $signedUrl($this->uncertainty_tif_path),
                ],
            ],
            'futureScenarios' => $this->futureProjections->map(fn (SpeciesFutureProjection $p) => [
                'name' => $p->scenario_name,
                'gcm' => $p->gcm,
                'ssp' => $p->ssp,
                'period' => $p->period,
                'url' => $signedUrl($p->continuous_tif_path),
            ])->values(),
        ];
    }

    public static function showCacheKey(int $plantId): string
    {
        return "sdm.show.{$plantId}";
    }

    /**
     * Called once per sdm:publish run (not per species) - index() returns
     * every published model in one response, so any species changing means
     * the whole thing needs a fresh query.
     */
    public static function forgetIndexCache(): void
    {
        ResilientCache::forget(self::INDEX_CACHE_KEY);
    }

    /** Called from sdm:publish for each species actually matched to a plant_species row. */
    public static function forgetShowCache(int $plantId): void
    {
        ResilientCache::forget(self::showCacheKey($plantId));
    }
}
