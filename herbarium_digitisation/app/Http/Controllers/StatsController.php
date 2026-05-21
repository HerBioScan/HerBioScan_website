<?php

namespace App\Http\Controllers;

use App\Models\HerbariumSheets;

class StatsController extends Controller
{
    public function getStats(\Illuminate\Http\Request $request)
    {
        $country  = $request->query('country');   // e.g. "Australia"
        $hasCoords = $request->query('has_coords'); // 'with' | 'without' | null

        // Returns a fresh query builder with the active filters pre-applied.
        // We call this as a closure so every aggregation gets its own clean builder.
        $base = function () use ($country, $hasCoords) {
            $q = HerbariumSheets::query();
            if ($country) {
                $q->where('country', $country);
            }
            if ($hasCoords === 'with') {
                $q->whereNotNull('latitude')->whereNotNull('longitude');
            } elseif ($hasCoords === 'without') {
                $q->where(function ($q2) {
                    $q2->whereNull('latitude')->orWhereNull('longitude');
                });
            }
            return $q;
        };

        $total    = $base()->count();
        $noCoords = $base()->where(function ($q) {
            $q->whereNull('latitude')->orWhereNull('longitude');
        })->count();

        $byCollectionYear = $base()
            ->selectRaw('YEAR(collection_date) as year, COUNT(*) as count')
            ->whereNotNull('collection_date')
            ->groupBy('year')
            ->orderBy('year')
            ->pluck('count', 'year');

        $byFamily = $base()
            ->selectRaw('family_name, COUNT(*) as count')
            ->whereNotNull('family_name')
            ->groupBy('family_name')
            ->orderByDesc('count')
            ->limit(10)
            ->pluck('count', 'family_name');

        $byCollector = $base()
            ->selectRaw('collector_name, COUNT(*) as count')
            ->whereNotNull('collector_name')
            ->where('collector_name', '!=', '')
            ->groupBy('collector_name')
            ->orderByDesc('count')
            ->limit(10)
            ->pluck('count', 'collector_name');

        $byCountry = $base()
            ->selectRaw('country, COUNT(*) as count')
            ->whereNotNull('country')
            ->where('country', '!=', '')
            ->groupBy('country')
            ->orderByDesc('count')
            ->limit(10)
            ->pluck('count', 'country');

        // Always unfiltered — used to populate the country dropdown on the frontend.
        $allCountries = HerbariumSheets::whereNotNull('country')
            ->where('country', '!=', '')
            ->distinct()
            ->orderBy('country')
            ->pluck('country');

        return response()->json([
            'total'               => $total,
            'no_coords'           => $noCoords,
            'with_coords'         => $total - $noCoords,
            'with_images'         => $base()->whereNotNull('sheet_thumbnail_path')->count(),
            'by_collection_year'  => $byCollectionYear,
            'by_family'           => $byFamily,
            'by_collector'        => $byCollector,
            'by_country'          => $byCountry,
            'all_countries'       => $allCountries,
        ]);
    }

    public function getDashboardData()
    {
        // 1. Get 5 random images for the Specimen Gallery (Optimized: only selects image path)
        // PERF: Replaced inRandomOrder() (ORDER BY RAND()) which scored every row in the table.
        //       Instead, pick a random offset and use LIMIT — O(1) vs O(n log n).
        $count = HerbariumSheets::whereNotNull('sheet_thumbnail_path')->count();
        $offset = max(0, rand(0, $count - 5));
        $galleryImages = HerbariumSheets::select(['sheet_id', 'sheet_thumbnail_path', 'scientific_name'])
        ->whereNotNull('sheet_thumbnail_path')
        ->skip($offset)
        ->limit(5)
        ->get()
        ->map(function ($sheet) {
            return [
                'id' => $sheet->sheet_id,
                'name' => $sheet->scientific_name ?? 'Unknown Species',
                'image_path' => '/storage/' . $sheet->sheet_thumbnail_path,
            ];
        });

        // 2. Get 4 random species for the "Recent Species Added" grid
        $recentSpecies = HerbariumSheets::select(['sheet_id', 'scientific_name', 'sheet_thumbnail_path', 'updated_at'])
            ->whereNotNull('sheet_thumbnail_path')
            ->latest('updated_at')
            ->limit(4)
            ->get()
            ->map(function ($sheet) {
                return [
                    'id' => $sheet->sheet_id,
                    'name' => $sheet->scientific_name ?? 'Unknown Species',
                    'image' => '/storage/' . $sheet->sheet_thumbnail_path,
                ];
            });
        // 3. Return both sets of data in a single API call
        return response()->json([
            'gallery' => $galleryImages,
            'recent' => $recentSpecies
        ]);
    }
}