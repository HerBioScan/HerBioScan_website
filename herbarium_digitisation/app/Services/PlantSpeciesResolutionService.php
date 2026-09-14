<?php

namespace App\Services;

use App\Models\PlantSpecies;

class PlantSpeciesResolutionService
{
    public function __construct(
        private readonly WfoSpeciesLookupService $wfoLookup,
    ) {
    }

    /**
     * Resolve a submitted species name to a canonical plant_species row,
     * ignoring the top-1 predicted species. Used by callers (e.g. herbarium
     * sheet ingestion) that have no prediction to compare against.
     */
    public function resolveOrCreate(string $submitted): ?PlantSpecies
    {
        return $this->resolveForConfirmation($submitted, null)?->species;
    }

    /**
     * Resolve a submitted species name to a canonical plant_species row,
     * tagging the outcome so callers can tell the user what happened:
     * (a) the name already exists in the catalog -> use as-is
     * (existing_match); (b) it's a WFO synonym of a catalog entry that
     * matches the top-1 predicted species -> use that entry
     * (synonym_of_prediction); (c) it's a WFO synonym of some other catalog
     * entry -> use that entry (synonym_of_other); (d) otherwise register it
     * as a new species, but only if WFO recognizes the name at all (rejects
     * typos/unrecognized names instead of polluting the catalog).
     */
    public function resolveForConfirmation(string $submitted, ?string $predictedSpecies): ?SpeciesResolution
    {
        $existing = $this->findByName($submitted);
        if ($existing) {
            return new SpeciesResolution($existing, SpeciesResolution::EXISTING_MATCH);
        }

        $wfoResult = $this->wfoLookup->check($submitted);
        $matches = $wfoResult['matches'] ?? [];

        $synonymHits = [];
        foreach ($matches as $match) {
            if (($match['status'] ?? null) !== 'SYNONYM') {
                continue;
            }

            foreach ($match['accepted_name'] ?? [] as $accepted) {
                $hit = $this->findByName($accepted['scientific_name']);
                if ($hit) {
                    $synonymHits[] = $hit;
                }
            }
        }

        if (!empty($synonymHits)) {
            if ($predictedSpecies !== null) {
                foreach ($synonymHits as $hit) {
                    if ($this->binomial($hit->scientific_name) === $this->binomial($predictedSpecies)) {
                        return new SpeciesResolution($hit, SpeciesResolution::SYNONYM_OF_PREDICTION);
                    }
                }
            }

            return new SpeciesResolution($synonymHits[0], SpeciesResolution::SYNONYM_OF_OTHER);
        }

        if (empty($matches)) {
            return null;
        }

        $match = $matches[0];
        $newName = trim($match['scientific_name'] . ' ' . ($match['authorship'] ?? ''));

        $created = PlantSpecies::create([
            'scientific_name' => $newName,
        ]);

        return new SpeciesResolution($created, SpeciesResolution::NEW_SPECIES);
    }

    public function findByName(string $name): ?PlantSpecies
    {
        $binomial = $this->binomial($name);
        if ($binomial === '') {
            return null;
        }

        return PlantSpecies::where('scientific_name', 'like', $binomial . '%')->first();
    }

    private function binomial(string $name): string
    {
        $tokens = preg_split('/\s+/', trim($name));
        return implode(' ', array_slice($tokens, 0, 2));
    }
}
