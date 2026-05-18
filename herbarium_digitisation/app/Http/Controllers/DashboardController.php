<?php

namespace App\Http\Controllers;

use App\Models\HerbariumSheets;
use Illuminate\Http\Response;

class DashboardController extends Controller
{
    public function getDashboardData()
    {
        // 1. Get 5 random images for the Specimen Gallery (Optimized: only selects image path)
        $galleryImages = HerbariumSheets::select(['sheet_id', 'sheet_image_path', 'scientific_name']) // <-- MUST ADD THIS
        ->whereNotNull('sheet_image_path')
        ->inRandomOrder()
        ->limit(5)
        ->get()
        ->map(function ($sheet) {
            return [
                'id' => $sheet->sheet_id,
                'name' => $sheet->scientific_name ?? 'Unknown Species', // <-- MUST MAP THIS
                'image_path' => $sheet->sheet_image_path
            ];
        });

        // 2. Get 4 random species for the "Recent Species Added" grid
        $recentSpecies = HerbariumSheets::select(['sheet_id', 'scientific_name', 'sheet_image_path', 'updated_at'])
            ->whereNotNull('sheet_image_path')
            ->latest('updated_at') // <-- This pulls the records sorted by newest date first
            ->limit(4)
            ->get()
            ->map(function ($sheet) {
                return [
                    'id' => $sheet->sheet_id,
                    'name' => $sheet->scientific_name ?? 'Unknown Species',
                    'image' => $sheet->sheet_image_path
                ];
            });
        // 3. Return both sets of data in a single API call
        return response()->json([
            'gallery' => $galleryImages,
            'recent' => $recentSpecies
        ]);
    }
}