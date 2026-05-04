<?php

namespace Database\Seeders;

use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;
use App\Models\HerbariumSheets;
use App\Models\PlantSpecies;
use Carbon\Carbon;

class HerbariumSheetsSeeder extends Seeder
{
    /**
     * Run the database seeds.
     */
    public function run(): void
    {
        $file = base_path('database/data/preserved_specimen_mock_data/herbarium_sheets.json');
        $data = json_decode(file_get_contents($file), true);
        
        $validSheets = [];

        foreach ($data as $item) {

            // ---------- Required Fields ----------
            if (
                empty($item['scientific_name']) ||
                empty($item['habitat']) ||
                empty($item['plant_description']) ||
                empty($item['sheet_image_path']) ||
                empty($item['latitude']) ||
                empty($item['longitude'])
            ) {
                continue;
            }

            // locality OR country must exist
            if (empty($item['locality']) && empty($item['country'])) {
                continue;
            }

            // collection_date and modified_date must be different
            if ($item['collection_date'] === $item['modified_date']) {
                continue;
            }

            // ---------- English filter ----------
            // Remove only if contains Chinese characters
            $textToCheck = 
                ($item['locality'] ?? '') . ' ' .
                ($item['country'] ?? '') . ' ' .
                ($item['plant_description'] ?? '');

            if (preg_match('/[\x{4e00}-\x{9fff}]/u', $textToCheck)) {
                continue;
            }

            $validSheets[] = $item;
        }

        // ---------- Ensure Each Species Has At Least One ----------
        $groupedBySpecies = [];

        foreach ($validSheets as $sheet) {
            $groupedBySpecies[$sheet['plant_id']][] = $sheet;
        }

        $finalSelection = [];

        // Step 1: Ensure one sheet per species
        foreach ($groupedBySpecies as $speciesSheets) {
            $finalSelection[] = $speciesSheets[0];
        }

        // Step 2: Fill up to 200 records
        foreach ($validSheets as $sheet) {

            if (count($finalSelection) >= 200) {
                break;
            }

            // Prevent duplicates
            if (!in_array($sheet, $finalSelection, true)) {
                $finalSelection[] = $sheet;
            }
        }

        // ---------- If still <200 (rare case), just take first 200 valid ----------
        if (count($finalSelection) < 200) {
            $finalSelection = array_slice($validSheets, 0, 200);
        }

        // ---------- Insert ----------
        foreach ($finalSelection as $item) {

            HerbariumSheets::create([
                'family_name' => $item['family_name'],
                'scientific_name' => $item['scientific_name'],
                'collector_name' => $item['collector_name'],
                'locality' => $item['locality'],
                'country' => $item['country'],
                'habitat' => $item['habitat'],
                'plant_description' => $item['plant_description'],
                'sheet_image_path' => $item['sheet_image_path'],
                'latitude' => $item['latitude'],
                'longitude' => $item['longitude'],
                'plant_id' => $item['plant_id'],
                'institution_id' => $item['institution_id'],
                'collection_date' => Carbon::parse($item['collection_date']),
                'modified_date' => Carbon::parse($item['modified_date']),
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
    }
}
