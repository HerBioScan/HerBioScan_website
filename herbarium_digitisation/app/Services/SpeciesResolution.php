<?php

namespace App\Services;

use App\Models\PlantSpecies;

final class SpeciesResolution
{
    public const NEW_SPECIES = 'new_species';
    public const EXISTING_MATCH = 'existing_match';
    public const SYNONYM_OF_PREDICTION = 'synonym_of_prediction';
    public const SYNONYM_OF_OTHER = 'synonym_of_other';

    public function __construct(
        public readonly PlantSpecies $species,
        public readonly string $note,
    ) {
    }
}
