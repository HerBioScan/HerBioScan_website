<?php

namespace App\Http\Controllers;

use App\Models\HerbariumSheets;

class DashboardController extends Controller
{
    public function getStats()
    {
        $total = HerbariumSheets::count();
        $noCoords = HerbariumSheets::whereNull('latitude')->orWhereNull('longitude')->count();
        $withImages = HerbariumSheets::whereNotNull('sheet_thumbnail_path')->count();

        $byCollectionYear = HerbariumSheets::selectRaw('YEAR(collection_date) as year, COUNT(*) as count')
            ->whereNotNull('collection_date')
            ->groupBy('year')
            ->orderBy('year')
            ->pluck('count', 'year');

        $byAddedYear = HerbariumSheets::selectRaw('YEAR(created_at) as year, COUNT(*) as count')
            ->whereNotNull('created_at')
            ->groupBy('year')
            ->orderBy('year')
            ->pluck('count', 'year');

        $byFamily = HerbariumSheets::selectRaw('family_name, COUNT(*) as count')
            ->whereNotNull('family_name')
            ->groupBy('family_name')
            ->orderByDesc('count')
            ->limit(10)
            ->pluck('count', 'family_name');

        return response()->json([
            'total' => $total,
            'no_coords' => $noCoords,
            'with_coords' => $total - $noCoords,
            'with_images' => $withImages,
            'by_collection_year' => $byCollectionYear,
            'by_added_year' => $byAddedYear,
            'by_family' => $byFamily,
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