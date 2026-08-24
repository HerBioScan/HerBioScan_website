<?php

namespace Database\Seeders;

use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;
use App\Models\PlantSpecies;

class PlantSpeciesSeeder extends Seeder
{
    /**
     * Run the database seeds.
     */
    public function run(): void
    {
        $file = base_path('database/data/mock_data/plant_species.json');
        $data = json_decode(file_get_contents($file), true);

        foreach ($data as $item) {
            PlantSpecies::create([
                'scientific_name' => $item['scientific_name'],
                'sample_sheet_image_path' => $item['sample_sheet_image_path'],
                'sample_field_photo_path' => $item['sample_field_photo_path'],
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
    }
}
