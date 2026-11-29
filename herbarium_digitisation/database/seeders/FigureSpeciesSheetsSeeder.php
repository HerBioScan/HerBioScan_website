<?php

namespace Database\Seeders;

use App\Models\HerbariumSheets;
use App\Support\SheetLocation;

/**
 * Adds every GBIF sheet of the species the paper figure is about (with or without image), on top of the
 * 500 sheets HerbariumSheetsSeeder selects, so the map (Panel A) shows their whole distribution.
 * Sheets already seeded are skipped, so it can run after HerbariumSheetsSeeder. A run leaves a mark:
 * the sheets without an image, which HerbariumSheetsSeeder never selects (it requires one); with a
 * sheet of these species already without an image, there is nothing to do, so running it twice adds
 * nothing.
 */
class FigureSpeciesSheetsSeeder extends HerbariumSheetsSeeder
{
    public const SPECIES = ['Dipterocarpus oblongifolius', 'Dipterocarpus confertus'];

    public function run(): void
    {
        if (HerbariumSheets::whereIn('scientific_name', self::SPECIES)->whereNull('sheet_image_path')->exists()) {
            $this->command?->info('Figure species: already seeded.');

            return;
        }

        $sheets = array_filter(
            json_decode(file_get_contents(base_path('database/data/mock_data/herbarium_sheets.json')), true),
            fn (array $sheet) => in_array($sheet['scientific_name'], self::SPECIES, true),
        );

        // a sheet with an image is the same sheet when its image URL is already stored; one without has
        // never been among the selected 500 (an image is a requirement there)
        $seeded = HerbariumSheets::query()->whereNotNull('sheet_image_path')
            ->whereIn('sheet_image_path', array_filter(array_column($sheets, 'sheet_image_path')))
            ->pluck('sheet_image_path')->flip();

        // sharing is counted over the whole file, not over these species
        $centroids = SheetLocation::datasetCentroidKeys();
        $now = now();
        $rows = array_map(
            fn (array $item) => $this->toRow($item, $now, $centroids),
            array_filter($sheets, fn (array $sheet) => ! isset($seeded[$sheet['sheet_image_path']])),
        );

        foreach (array_chunk($rows, 500) as $chunk) {
            HerbariumSheets::insert($chunk);
        }

        $this->command?->info('Figure species: '.count($rows).' more GBIF sheets of '.implode(' and ', self::SPECIES).'.');
    }
}
