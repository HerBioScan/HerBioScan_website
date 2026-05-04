<?php

namespace App\Http\Controllers;

use App\Models\HerbariumSheets;
use Illuminate\Http\Request;
use Carbon\Carbon;

class MapController extends Controller
{
    public function getSpecimens()
    {
        $sheets = HerbariumSheets::select([
            'sheet_id',
            'family_name',
            'scientific_name',
            'collector_name',
            'locality',
            'country',
            'latitude',
            'longitude',
            'collection_date',
            'sheet_image_path'
        ])
        ->whereNotNull('latitude')
        ->whereNotNull('longitude')
        ->get();

        $formattedData = $sheets->map(function ($sheet) {
            return [
                'id' => $sheet->sheet_id,
                'name' => $sheet->scientific_name ?? 'Unknown Species',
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
                'image' => $sheet->sheet_image_path,
            ];
        });

        return response()->json($formattedData);
    }
}