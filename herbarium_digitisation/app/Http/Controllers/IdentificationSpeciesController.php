<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;

class IdentificationSpeciesController extends Controller
{
    public function index()
    {
        // Updated to point to the correct subfolder
        $path = storage_path('app/public/identification_pipeline/class_statistics_without_test.csv');

        // It's a good habit to check if the file exists first to prevent crashes
        if (!file_exists($path)) {
            return response()->json([
                'error' => 'Species file not found.',
                'attempted_path' => $path
            ], 404);
        }

        $rows = array_map('str_getcsv', file($path));

        $header = array_shift($rows);

        $species = [];

        foreach ($rows as $row) {
            // Added a quick check to skip empty rows if the CSV has any trailing newlines
            if (empty($row) || !isset($row[0])) {
                continue;
            }

            $species[] = [
                'class_id' => $row[0],
                'species_name' => $row[1],
            ];
        }

        return response()->json($species);
    }
}
