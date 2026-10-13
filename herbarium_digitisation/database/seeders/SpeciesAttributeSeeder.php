<?php

namespace Database\Seeders;

use App\Services\SpeciesAttributeImportService;
use Illuminate\Database\Seeder;

class SpeciesAttributeSeeder extends Seeder
{
    public function run(): void
    {
        if (!is_file(base_path('database/data/ground_truth.json'))) {
            $this->command?->warn('database/data/ground_truth.json not found - skipping species attributes.');

            return;
        }

        $result =app(SpeciesAttributeImportService::class)->import();

        $this->command?->info("Imported {$result['attributes']} attributes, {$result['links']} links across {$result['species_matched']} species.");
        foreach ($result['unmatched'] as $name) {
            $this->command?->warn("No plant_species row for: {$name}");
        }
    }
}
