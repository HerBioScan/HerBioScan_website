<?php

namespace Database\Seeders;

use App\Models\HerbariumSheets;
use App\Support\SheetLocation;

/**
 * HerbariumSheetsSeeder only picks GBIF records that have an image, so a species whose records are all
 * image-less ends up with no sheet and an empty /species/{id} page. This adds every record of such a
 * species (a species that has no sheet yet), image or not. Species that already have a sheet are left
 * alone, so it is safe to run again.
 */
class ImagelessSpeciesSheetsSeeder extends HerbariumSheetsSeeder
{
    public function run(): void
    {
        $sheets = json_decode(file_get_contents(base_path('database/data/mock_data/herbarium_sheets.json')), true);
        $species = json_decode(file_get_contents(base_path('database/data/mock_data/plant_species.json')), true);

        $haveSheets = HerbariumSheets::query()->whereNotNull('plant_id')->distinct()->pluck('plant_id')->flip();
        $missing = array_filter(array_column($species, 'plant_id'), fn ($id) => ! isset($haveSheets[$id]));

        $centroids = SheetLocation::centroidKeys($sheets); // sharing is counted over the whole file
        $images = FigureSpeciesSheetsSeeder::foundImages('imageless_sheet_images.csv'); // sheet_id in the JSON => image URL
        $now = now();
        $rows = array_map(
            fn (array $item) => $this->toRow(
                ['sheet_image_path' => $item['sheet_image_path'] ?: ($images[$item['sheet_id']] ?? null)] + $item,
                $now,
                $centroids,
            ),
            array_filter($sheets, fn (array $sheet) => in_array($sheet['plant_id'], $missing)),
        );

        foreach (array_chunk($rows, 500) as $chunk) {
            HerbariumSheets::insert($chunk);
        }

        $this->command?->info('Species without a sheet: '.count($rows).' image-less GBIF sheets added.');
    }
}
