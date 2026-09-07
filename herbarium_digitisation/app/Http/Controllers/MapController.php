<?php

namespace App\Http\Controllers;

use App\Models\HerbariumSheets;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Carbon\Carbon;

class MapController extends Controller
{
    public function getSpecimens()
    {
        // PERF: Added limit(2000) — previously fetched unbounded rows into PHP memory.
        //       2000 pins is more than enough for the map view; the DB does the cut cheaply.
        $sheets = HerbariumSheets::select([
            'sheet_id',
            'family_name',
            'scientific_name',
            'identified_as',
            'collector_name',
            'locality',
            'country',
            'latitude',
            'longitude',
            'collection_date',
            'sheet_thumbnail_path'
        ])
        ->whereNotNull('latitude')
        ->whereNotNull('longitude')
        ->limit(2000)
        ->get();

        $formattedData = $sheets->map(function ($sheet) {
            return [
                'id' => $sheet->sheet_id,
                // Displayed name: what the sheet was actually identified/labeled as.
                'name' => $sheet->identified_as ?? $sheet->scientific_name ?? 'Unknown Species',
                // Kept separately (not shown) for species grouping/matching on the
                // frontend -- identified_as can be a taxonomic synonym of this, so
                // matching against the selected species must use this field instead.
                'scientific_name' => $sheet->scientific_name,
                'family' => $sheet->family_name ?? 'N/A',
                'collector' => $sheet->collector_name ?? 'Unknown Collector',
                'location' => $sheet->locality,
                'country' => $sheet->country ?? 'Unknown Country',
                'coords' => [
                    (float)$sheet->latitude,
                    (float)$sheet->longitude
                ],
                'year' => $sheet->collection_date ? Carbon::parse($sheet->collection_date)->year : null,
                'full_date' => $sheet->collection_date ? Carbon::parse($sheet->collection_date)->format('d M Y') : 'N/A',
                'image' => $sheet->sheet_thumbnail_path
                    ? Storage::disk('s3')->temporaryUrl($sheet->sheet_thumbnail_path, now()->addMinutes(15))
                    : null,
            ];
        });

        return response()->json($formattedData);
    }
}