<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

class PlantSpecies extends Model
{
    /** @use HasFactory<\Database\Factories\PlantSpeciesFactory> */
    use HasFactory;

    protected $table ='plant_species';
    protected $primaryKey = 'plant_id';
    protected $fillable= ['scientific_name','sample_sheet_image_path','sample_field_photo_path'];

    // Named "traits" (not "attributes") to avoid clashing with Eloquent's $attributes.
    public function traits(): BelongsToMany
    {
        return $this->belongsToMany(
            SpeciesAttribute::class,
            'plant_species_attribute',
            'plant_id',
            'attribute_id',
            'plant_id',
            'attribute_id',
        );
    }
}
