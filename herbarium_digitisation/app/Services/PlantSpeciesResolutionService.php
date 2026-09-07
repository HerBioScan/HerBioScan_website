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
     * Resolve a submitted species name to a canonical plant_species row:
     * (a) already exists -> use as-is, (b) is a WFO synonym of something that
     * already exists -> use the existing canonical record, (c) otherwise
     * register it as a new species, but only if WFO recognizes the name at
     * all (rejects typos/unrecognized names instead of polluting the catalog).
     */
    public function resolveOrCreate(string $submitted): ?PlantSpecies
    {
        $existing = $this->findByName($submitted);
        if ($existing) {
            return $existing;
        }

        $wfoResult = $this->wfoLookup->check($submitted);
        $matches = $wfoResult['matches'] ?? [];

        foreach ($matches as $match) {
            if (($match['status'] ?? null) !== 'SYNONYM') {
                continue;
            }

            foreach ($match['accepted_name'] ?? [] as $accepted) {
                $existing = $this->findByName($accepted['scientific_name']);
                if ($existing) {
                    return $existing;
                }
            }
        }

        if (empty($matches)) {
            return null;
        }

        $match = $matches[0];
        $newName = trim($match['scientific_name'] . ' ' . ($match['authorship'] ?? ''));

        return PlantSpecies::create([
            'scientific_name' => $newName,
            'sample_image_path' => null,
        ]);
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
