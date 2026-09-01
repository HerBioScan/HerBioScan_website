<?php

namespace Database\Seeders;

use App\Models\FieldPhoto;
use Carbon\Carbon;
use Database\Seeders\Concerns\MapsBucketImages;
use Database\Seeders\Concerns\SelectsQualityRecords;
use Illuminate\Database\Seeder;

class FieldPhotosSeeder extends Seeder
{
    use SelectsQualityRecords;
    use MapsBucketImages;

    private const TARGET = 200;

    /**
     * Run the database seeds.
     */
    public function run(): void
    {
        $photos = json_decode(file_get_contents(base_path('database/data/mock_data/field_photos.json')), true);
        $species = json_decode(file_get_contents(base_path('database/data/mock_data/plant_species.json')), true);

        // habitat is never populated in the field-photo GBIF export, so it is
        // excluded from the completeness score.
        $selected = $this->selectQualityRecords(
            records: $photos,
            idField: 'photo_id',
            hardFields: ['family_name', 'scientific_name', 'identified_as', 'locality', 'country', 'photo_image_path'],
            scoreFields: ['collector_name', 'plant_description', 'latitude', 'longitude'],
            allSpeciesIds: array_column($species, 'plant_id'),
            target: self::TARGET,
        );

        $now = now();
        $rows = array_map(function (array $item) use ($now) {
            return [
                'family_name' => $item['family_name'],
                'scientific_name' => $item['scientific_name'],
                'identified_as' => $item['identified_as'],
                'collector_name' => $item['collector_name'],
                'locality' => $item['locality'],
                'country' => $item['country'],
                'habitat' => $item['habitat'],
                'plant_description' => $item['plant_description'],
                'photo_image_path' => $item['photo_image_path'],
                'photo_original_path' => $this->bucketOriginalPath('photo', $item['photo_image_path']),
                'latitude' => $item['latitude'],
                'longitude' => $item['longitude'],
                'plant_id' => $item['plant_id'],
                'institution_id' => $item['institution_id'],
                'collection_date' => Carbon::parse($item['collection_date']),
                'modified_date' => Carbon::parse($item['modified_date']),
                'created_at' => $now,
                'updated_at' => $now,
            ];
        }, $selected);

        foreach (array_chunk($rows, 500) as $chunk) {
            FieldPhoto::insert($chunk);
        }
    }
}
