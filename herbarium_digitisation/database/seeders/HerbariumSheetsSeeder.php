<?php

namespace Database\Seeders;

use App\Models\HerbariumSheets;
use App\Support\SheetLocation;
use Carbon\Carbon;
use Carbon\CarbonInterface;
use Database\Seeders\Concerns\MapsBucketImages;
use Database\Seeders\Concerns\SelectsQualityRecords;
use Illuminate\Database\Seeder;

class HerbariumSheetsSeeder extends Seeder
{
    use MapsBucketImages;
    use SelectsQualityRecords;

    private const TARGET = 500;

    /**
     * Run the database seeds.
     */
    public function run(): void
    {
        $sheets = json_decode(file_get_contents(base_path('database/data/mock_data/herbarium_sheets.json')), true);
        $species = json_decode(file_get_contents(base_path('database/data/mock_data/plant_species.json')), true);

        $selected = $this->selectQualityRecords(
            records: $sheets,
            idField: 'sheet_id',
            hardFields: ['family_name', 'scientific_name', 'identified_as', 'locality', 'sheet_image_path'],
            scoreFields: ['country', 'collector_name', 'habitat', 'plant_description', 'latitude', 'longitude'],
            allSpeciesIds: array_column($species, 'plant_id'),
            target: self::TARGET,
        );

        // centroids are found over the whole file, not just the 500 seeded sheets
        $centroids = SheetLocation::centroidKeys($sheets);

        $now = now();
        $rows = array_map(fn (array $item) => $this->toRow($item, $now, $centroids), $selected);

        foreach (array_chunk($rows, 500) as $chunk) {
            HerbariumSheets::insert($chunk);
        }
    }

    /** The herbarium_sheets row of one record of mock_data/herbarium_sheets.json. */
    protected function toRow(array $item, CarbonInterface $now, array $centroids): array
    {
        return [
            'family_name' => $item['family_name'],
            'scientific_name' => $item['scientific_name'],
            'identified_as' => $item['identified_as'],
            'collector_name' => $item['collector_name'],
            'locality' => $item['locality'],
            'country' => $item['country'],
            'habitat' => $item['habitat'],
            'plant_description' => $item['plant_description'],
            'sheet_image_path' => $item['sheet_image_path'],
            'sheet_original_path' => $this->bucketOriginalPath('sheet', $item['sheet_image_path']),
            'latitude' => $item['latitude'],
            'longitude' => $item['longitude'],
            'coordinates_approximate' => SheetLocation::isApproximate($item['latitude'], $item['longitude'], $centroids),
            'region' => SheetLocation::region($item['country'], $item['latitude'], $item['longitude'], $item['locality']),
            'plant_id' => $item['plant_id'],
            'institution_id' => $item['institution_id'],
            'collection_date' => $item['collection_date'] ? Carbon::parse($item['collection_date']) : null,
            'modified_date' => $item['modified_date'] ? Carbon::parse($item['modified_date']) : null,
            'created_at' => $now,
            'updated_at' => $now,
        ];
    }
}
