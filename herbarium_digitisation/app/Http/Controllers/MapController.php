<?php

namespace App\Http\Controllers;

use App\Concerns\SignsS3Urls;
use App\Models\HerbariumSheets;
use App\Support\ResilientCache;
use Carbon\Carbon;

class MapController extends Controller
{
    use SignsS3Urls;

    public function getSpecimens()
    {
        // 10 min, not longer - matches SignsS3Urls::signedUrl()'s own cache
        // window (validMinutes-5, default 15-5=10) exactly, so this never
        // serves a response holding an already-expired signed image URL.
        // Invalidated immediately on any write via HerbariumSheets::
        // forgetMapCache() (publish/remove/edit) - this TTL is just the
        // fallback for a write path that call ever misses. Prefers redis
        // (falls back to database automatically) via ResilientCache - see
        // that class for why a plain Cache::remember() isn't used here.
        $formattedData = ResilientCache::remember(
            HerbariumSheets::MAP_CACHE_KEY,
            now()->addMinutes(10),
            function () {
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
                    'region',
                    'coordinates_approximate',
                    'collection_date',
                    'sheet_thumbnail_path',
                    'sheet_original_path',
                    'sheet_image_path',
                ])
                    ->whereNotNull('latitude')
                    ->whereNotNull('longitude')
                    ->limit(2000)
                    ->get();

                return $sheets->map(function ($sheet) {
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
                        'region' => $sheet->region,
                        // a country / state centroid rather than a collecting site: the map can hide these
                        'approximate' => (bool) $sheet->coordinates_approximate,
                        'coords' => [
                            (float) $sheet->latitude,
                            (float) $sheet->longitude,
                        ],
                        'year' => $sheet->collection_date ? Carbon::parse($sheet->collection_date)->year : null,
                        'full_date' => $sheet->collection_date ? Carbon::parse($sheet->collection_date)->format('d M Y') : 'N/A',
                        'image' => $sheet->sheet_thumbnail_path
                            ? $this->signedUrl($sheet->sheet_thumbnail_path)
                            : ($sheet->sheet_original_path
                                ? $this->signedUrl($sheet->sheet_original_path)
                                : $sheet->sheet_image_path),
                    ];
                });
            }
        );

        return response()->json($formattedData);
    }
}
