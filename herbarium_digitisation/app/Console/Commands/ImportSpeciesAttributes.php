<?php

namespace App\Console\Commands;

use App\Services\SpeciesAttributeImportService;
use Illuminate\Console\Command;

class ImportSpeciesAttributes extends Command
{
    protected $signature = 'species:import-attributes {path? : Path to ground_truth.json (defaults to database/data/ground_truth.json)}';

    protected $description = 'Import species morphological attributes (gallery filters) from ground_truth.json';

    public function handle(SpeciesAttributeImportService $importer): int
    {
        $result = $importer->import($this->argument('path'));

        $this->info("Imported {$result['attributes']} attributes, {$result['links']} links across {$result['species_matched']} species.");
        foreach ($result['unmatched'] as $name) {
            $this->warn("No plant_species row for: {$name}");
        }

        return self::SUCCESS;
    }
}
