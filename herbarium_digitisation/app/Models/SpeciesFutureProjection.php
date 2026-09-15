<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SpeciesFutureProjection extends Model
{
    protected $fillable = [
        'species_distribution_model_id',
        'scenario_name',
        'gcm',
        'ssp',
        'period',
        'continuous_tif_path',
    ];

    public function speciesDistributionModel(): BelongsTo
    {
        return $this->belongsTo(SpeciesDistributionModel::class);
    }
}
