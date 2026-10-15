<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

class SpeciesAttribute extends Model
{
    protected $table = 'species_attributes';
    protected $primaryKey = 'attribute_id';
    protected $fillable = ['name', 'category'];

    public function species(): BelongsToMany
    {
        return $this->belongsToMany(
            PlantSpecies::class,
            'plant_species_attribute',
            'attribute_id',
            'plant_id',
            'attribute_id',
            'plant_id',
        );
    }
}
