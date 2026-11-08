<?php

namespace App\Http\Controllers;

use App\Models\HerbariumSheets;
use Illuminate\Support\Facades\Storage;

class StatsController extends Controller
{
    public function getStats(\Illuminate\Http\Request $request)
    {
        $country  = $request->query('country');   // e.g. "Australia"
        $hasCoords = $request->query('has_coords'); // 'with' | 'without' | null
        $species  = $request->query('species');    // trimmed scientific_name

        // Returns a fresh query builder with the active filters pre-applied.
        // We call this as a closure so every aggregation gets its own clean builder.
        $base = function () use ($country, $hasCoords, $species) {
            $q = HerbariumSheets::query();
            if ($country) {
                $q->where('country', $country);
            }
            if ($species) {
                // scientific_name isn't trimmed in the column itself (see by_species
                // above), so match the dropdown's trimmed values the same way.
                $q->whereRaw('TRIM(scientific_name) = ?', [$species]);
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
            ->selectRaw('EXTRACT(YEAR FROM collection_date) as year, COUNT(*) as count')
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

        $bySpecies = $base()
            ->selectRaw('TRIM(scientific_name) as scientific_name, COUNT(*) as count')
            ->whereNotNull('scientific_name')
            ->whereRaw("TRIM(scientific_name) != ''")
            ->groupByRaw('TRIM(scientific_name)')
            ->orderByDesc('count')
            ->limit(10)
            ->pluck('count', 'scientific_name');

        $byCollector = $base()
            ->selectRaw('TRIM(collector_name) as collector_name, COUNT(*) as count')
            ->whereNotNull('collector_name')
            ->whereRaw("TRIM(collector_name) != ''")
            ->groupByRaw('TRIM(collector_name)')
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

        // Month x decade grid for the seasonality heatmap. Built the same way as
        // by_collection_year: a continuous range (zero-filled) so gaps are visible
        // rather than skipped.
        $seasonRows = $base()
            ->selectRaw('EXTRACT(YEAR FROM collection_date) as year, EXTRACT(MONTH FROM collection_date) as month, COUNT(*) as count')
            ->whereNotNull('collection_date')
            ->groupBy('year', 'month')
            ->get();

        // Also kept at year granularity (sparse — not zero-filled across the
        // whole range, since that could span 200+ years). The frontend zero-fills
        // only the decade/century window the user actually drills into.
        $bySeason = [];
        $bySeasonYear = [];
        foreach ($seasonRows as $row) {
            $year   = (int) $row->year;
            $decade = (int) (floor($year / 10) * 10);
            $month  = (int) $row->month;
            $count  = (int) $row->count;
            $bySeason[$decade][$month] = ($bySeason[$decade][$month] ?? 0) + $count;
            $bySeasonYear[$year][$month] = ($bySeasonYear[$year][$month] ?? 0) + $count;
        }
        if (!empty($bySeason)) {
            $minDecade = min(array_keys($bySeason));
            $maxDecade = max(array_keys($bySeason));
            for ($d = $minDecade; $d <= $maxDecade; $d += 10) {
                for ($m = 1; $m <= 12; $m++) {
                    $bySeason[$d][$m] = $bySeason[$d][$m] ?? 0;
                }
            }
            ksort($bySeason);
            foreach ($bySeason as &$months) {
                ksort($months);
            }
            unset($months);
        }
        if (!empty($bySeasonYear)) {
            ksort($bySeasonYear);
            foreach ($bySeasonYear as &$months) {
                ksort($months);
            }
            unset($months);
        }

        // Always unfiltered — used to populate the country dropdown on the frontend.
        $allCountries = HerbariumSheets::whereNotNull('country')
            ->where('country', '!=', '')
            ->distinct()
            ->orderBy('country')
            ->pluck('country');

        // Same for the species dropdown — trimmed, to match how `species` is matched above.
        $allSpecies = HerbariumSheets::selectRaw('DISTINCT TRIM(scientific_name) as scientific_name')
            ->whereNotNull('scientific_name')
            ->whereRaw("TRIM(scientific_name) != ''")
            ->orderBy('scientific_name')
            ->pluck('scientific_name');

        return response()->json([
            'total'               => $total,
            'no_coords'           => $noCoords,
            'with_coords'         => $total - $noCoords,
            'with_images'         => $base()->whereNotNull('sheet_thumbnail_path')->count(),
            'without_images'      => $base()->whereNull('sheet_thumbnail_path')->count(),
            'with_colour_corrected_images' => $base()
                ->whereHas('sourceImage', fn ($q) => $q->where('cc_decision', 'corrected'))
                ->count(),
            'by_collection_year'  => $byCollectionYear,
            'by_family'           => $byFamily,
            'by_species'          => $bySpecies,
            'by_collector'        => $byCollector,
            'by_country'          => $byCountry,
            'by_season'           => $bySeason,
            'by_season_year'      => $bySeasonYear,
            'all_countries'       => $allCountries,
            'all_species'         => $allSpecies,
        ]);
    }

    public function getRecords(\Illuminate\Http\Request $request)
    {
        $country   = $request->query('country');
        $hasCoords = $request->query('has_coords');
        $species   = $request->query('species');
        $page      = max(1, (int) $request->query('page', 1));
        $perPage   = 25;

        $q = HerbariumSheets::query()
            ->select(['herbarium_sheets.sheet_id', 'scientific_name', 'identified_as', 'collector_name', 'country', 'collection_date', 'latitude', 'longitude', 'institutions.institution_name'])
            ->leftJoin('institutions', 'herbarium_sheets.institution_id', '=', 'institutions.institution_id');

        if ($country) {
            $q->where('country', $country);
        }
        if ($species) {
            $q->whereRaw('TRIM(herbarium_sheets.scientific_name) = ?', [$species]);
        }
        if ($hasCoords === 'with') {
            $q->whereNotNull('latitude')->whereNotNull('longitude');
        } elseif ($hasCoords === 'without') {
            $q->where(function ($q2) {
                $q2->whereNull('latitude')->orWhereNull('longitude');
            });
        }

        $allowedSortCols = [
            'identified_as'    => 'herbarium_sheets.identified_as',
            'institution_name' => 'institutions.institution_name',
            'collector_name'   => 'herbarium_sheets.collector_name',
            'country'          => 'herbarium_sheets.country',
            'collection_date'  => 'herbarium_sheets.collection_date',
        ];
        $sortBy  = $request->query('sort_by');
        $sortDir = $request->query('sort_dir') === 'desc' ? 'desc' : 'asc';
        $sortCol = isset($allowedSortCols[$sortBy]) ? $allowedSortCols[$sortBy] : 'herbarium_sheets.sheet_id';

        $total   = $q->count();
        $records = $q->orderBy($sortCol, $sortDir)->skip(($page - 1) * $perPage)->limit($perPage)->get();

        return response()->json([
            'records'     => $records,
            'total'       => $total,
            'page'        => $page,
            'per_page'    => $perPage,
            'total_pages' => (int) ceil($total / $perPage),
        ]);
    }

    public function getDashboardData()
    {
        // 1. Get 5 random images for the Specimen Gallery (Optimized: only selects image path)
        // PERF: Replaced inRandomOrder() (ORDER BY RAND()) which scored every row in the table.
        //       Instead, pick a random offset and use LIMIT — O(1) vs O(n log n).
        $count = HerbariumSheets::whereNotNull('sheet_thumbnail_path')->count();
        $offset = max(0, rand(0, $count - 5));
        $galleryImages = HerbariumSheets::select(['sheet_id', 'sheet_thumbnail_path', 'scientific_name', 'identified_as'])
        ->whereNotNull('sheet_thumbnail_path')
        ->skip($offset)
        ->limit(5)
        ->get()
        ->map(function ($sheet) {
            return [
                'id' => $sheet->sheet_id,
                'name' => $sheet->identified_as ?? $sheet->scientific_name ?? 'Unknown Species',
                'image_path' => Storage::disk('s3')->temporaryUrl($sheet->sheet_thumbnail_path, now()->addMinutes(15)),
            ];
        });

        // 2. Get 4 random species for the "Recent Species Added" grid
        $recentSpecies = HerbariumSheets::select(['sheet_id', 'scientific_name', 'identified_as', 'sheet_thumbnail_path', 'updated_at'])
            ->whereNotNull('sheet_thumbnail_path')
            ->latest('updated_at')
            ->limit(5)
            ->get()
            ->map(function ($sheet) {
                return [
                    'id' => $sheet->sheet_id,
                    'name' => $sheet->identified_as ?? $sheet->scientific_name ?? 'Unknown Species',
                    'image' => Storage::disk('s3')->temporaryUrl($sheet->sheet_thumbnail_path, now()->addMinutes(15)),
                ];
            });
        // 3. Return both sets of data in a single API call
        return response()->json([
            'gallery' => $galleryImages,
            'recent' => $recentSpecies
        ]);
    }
}