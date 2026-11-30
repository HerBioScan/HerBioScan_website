<?php

namespace App\Http\Controllers;

use App\Concerns\SignsS3Urls;
use App\Models\HerbariumSheets;
use Illuminate\Support\Facades\Cache;

class StatsController extends Controller
{
    use SignsS3Urls;

    // Generic English stopwords plus OCR/habitat-boilerplate terms (units,
    // compass points, filler nouns) found by inspecting the actual top-50
    // result against the live `habitat` column - not guessed blind. Expect to
    // revisit this list as more data comes in; it's a known, deliberately
    // small/tunable set, not an exhaustive NLP stopword corpus.
    private const HABITAT_STOPWORDS = [
        'the', 'a', 'an', 'and', 'or', 'of', 'in', 'on', 'at', 'to', 'with', 'by', 'is', 'are',
        'was', 'were', 'be', 'been', 'being', 'not', 'no', 'nor', 'but', 'if', 'as', 'it', 'its',
        'this', 'that', 'these', 'those', 'from', 'up', 'down', 'into', 'onto', 'near', 'around',
        'about', 'over', 'under', 'between', 'than', 'then', 'also', 'very', 'more', 'most',
        'much', 'many', 'few', 'some', 'such', 'only', 'just', 'out', 'off', 'both', 'each',
        'per', 'all', 'any', 'other', 'same', 'so', 'can', 'will', 'may', 'might',
        'i', 'we', 'you', 'he', 'she', 'they', 'them', 'his', 'her', 'their', 'our', 'your',
        'seen', 'found', 'growing', 'grown', 'grow', 'grows', 'approx', 'approximately', 'ca',
        'e', 'w', 'n', 's', 'ne', 'nw', 'se', 'sw', 'x', 'm', 'ft', 'cm', 'mm', 'km', 'kg', 'g',
        'no', 'nd', 'field', 'notes', 'note', 'side', 'top', 'land', 'area', 'along', 'place',
        'well', 'ground', 'road', 'country', 'lower', 'part',
    ];

    public function getStats(\Illuminate\Http\Request $request)
    {
        $country  = $request->query('country');   // e.g. "Australia"
        $hasCoords = $request->query('has_coords'); // 'with' | 'without' | null
        $species  = $request->query('species');    // trimmed scientific_name

        // Every filter combination re-runs ~15 full-table aggregate queries
        // (totals, KPI counts, by-year, by-family, by-species, by-collector,
        // by-country, the two season grids, image/colour-correction counts,
        // watchlist, geographic range). Caching the result per filter combo
        // means re-toggling between a handful of filters - the common case
        // on this page - hits the cache instead of the DB after the first
        // load. 5 minutes caps how stale the numbers can get after new
        // sheets are digitised; there's no cache-invalidation hook on
        // ingestion, so this is a deliberate staleness/complexity trade-off
        // rather than an oversight.
        $cacheKey = 'stats.summary.' . md5(json_encode([$country, $hasCoords, $species]));

        $summary = $this->cacheRemember($cacheKey, now()->addMinutes(5), function () use ($country, $hasCoords, $species) {
            return $this->buildStatsSummary($country, $hasCoords, $species);
        });

        // Unfiltered, so one cache entry serves every filter combination -
        // they rarely change (a new country/species appearing), hence the
        // longer TTL.
        $allCountries = $this->cacheRemember('stats.all_countries', now()->addMinutes(30), function () {
            return HerbariumSheets::whereNotNull('country')
                ->where('country', '!=', '')
                ->distinct()
                ->orderBy('country')
                ->pluck('country');
        });
        $allSpecies = $this->cacheRemember('stats.all_species', now()->addMinutes(30), function () {
            return HerbariumSheets::selectRaw('DISTINCT TRIM(scientific_name) as scientific_name')
                ->whereNotNull('scientific_name')
                ->whereRaw("TRIM(scientific_name) != ''")
                ->orderBy('scientific_name')
                ->pluck('scientific_name');
        });

        return response()->json($summary + [
            'all_countries' => $allCountries,
            'all_species'   => $allSpecies,
        ]);
    }

    // Explicitly the 'database' store rather than Cache::remember() (which
    // would follow CACHE_STORE, i.e. Redis in this app) - stats caching has
    // no need for Redis's speed or pub/sub, and pinning it to the database
    // store means it doesn't depend on Redis being up at all, separately
    // from whatever the rest of the app uses Redis for (sessions, queues).
    // Still wrapped in a try/catch: caching here is a performance
    // optimisation, not a dependency the page should go down over.
    private function cacheRemember(string $key, $ttl, callable $callback)
    {
        try {
            return Cache::store('database')->remember($key, $ttl, $callback);
        } catch (\Throwable $e) {
            report($e);
            return $callback();
        }
    }

    private function buildStatsSummary(?string $country, ?string $hasCoords, ?string $species): array
    {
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

        // Basic KPI counts - the "how big/broad is this collection" numbers
        // a dashboard needs before any deeper story on top of it.
        $nSpecies = (int) $base()
            ->whereNotNull('scientific_name')
            ->whereRaw("TRIM(scientific_name) != ''")
            ->selectRaw("COUNT(DISTINCT TRIM(scientific_name)) as c")
            ->value('c');
        $nFamilies = (int) $base()
            ->whereNotNull('family_name')
            ->where('family_name', '!=', '')
            ->selectRaw('COUNT(DISTINCT family_name) as c')
            ->value('c');
        $nCollectors = (int) $base()
            ->whereNotNull('collector_name')
            ->whereRaw("TRIM(collector_name) != ''")
            ->selectRaw("COUNT(DISTINCT TRIM(collector_name)) as c")
            ->value('c');
        $nCountries = (int) $base()
            ->whereNotNull('country')
            ->where('country', '!=', '')
            ->selectRaw('COUNT(DISTINCT country) as c')
            ->value('c');
        $dateRange = $base()
            ->whereNotNull('collection_date')
            ->selectRaw(
                'MIN(EXTRACT(YEAR FROM collection_date)) as min_year, '
                .'MAX(EXTRACT(YEAR FROM collection_date)) as max_year'
            )
            ->first();
        $earliestYear = $dateRange && $dateRange->min_year !== null ? (int) $dateRange->min_year : null;
        $latestYear   = $dateRange && $dateRange->max_year !== null ? (int) $dateRange->max_year : null;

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

        // Conservation watchlist: per species, how many specimens exist and
        // the first/last year it was ever collected. A species with few
        // specimens and/or a last-collected year far in the past reads as
        // either rare in the collection or possibly undersampled/declining -
        // the frontend ranks by "years since last collected" and flags
        // singletons, we just supply the raw per-species numbers here.
        $speciesWatchlist = $base()
            ->selectRaw(
                'TRIM(scientific_name) as scientific_name, COUNT(*) as count, '
                .'MIN(EXTRACT(YEAR FROM collection_date)) as first_year, '
                .'MAX(EXTRACT(YEAR FROM collection_date)) as last_year'
            )
            ->whereNotNull('scientific_name')
            ->whereRaw("TRIM(scientific_name) != ''")
            ->groupByRaw('TRIM(scientific_name)')
            ->get()
            ->map(fn ($row) => [
                'scientific_name' => $row->scientific_name,
                'count'           => (int) $row->count,
                'first_year'      => $row->first_year !== null ? (int) $row->first_year : null,
                'last_year'       => $row->last_year !== null ? (int) $row->last_year : null,
            ]);

        // Geographic range per species: the top 10 species that span the
        // most distinct countries, each broken down by how many specimens
        // came from which country - rendered as a stacked bar per species so
        // the spread itself is visible, not just a count of it.
        $topRangeSpecies = $base()
            ->selectRaw(
                "TRIM(scientific_name) as scientific_name, "
                .'COUNT(DISTINCT NULLIF(country, \'\')) as n_countries, '
                .'COUNT(*) as count'
            )
            ->whereNotNull('scientific_name')
            ->whereRaw("TRIM(scientific_name) != ''")
            ->whereNotNull('country')
            ->where('country', '!=', '')
            ->groupByRaw('TRIM(scientific_name)')
            ->orderByDesc('n_countries')
            ->orderByDesc('count')
            ->limit(10)
            ->get();

        $rangeSpeciesNames = $topRangeSpecies->pluck('scientific_name')->all();

        $countryBreakdownByspecies = empty($rangeSpeciesNames)
            ? collect()
            : $base()
                ->selectRaw('TRIM(scientific_name) as scientific_name, country, COUNT(*) as count')
                ->whereRaw(
                    'TRIM(scientific_name) IN ('.implode(',', array_fill(0, count($rangeSpeciesNames), '?')).')',
                    $rangeSpeciesNames
                )
                ->whereNotNull('country')
                ->where('country', '!=', '')
                ->groupByRaw('TRIM(scientific_name), country')
                ->get()
                ->groupBy('scientific_name');

        // Habitat keyword frequency: how many specimens' free-text `habitat`
        // field mention each term (document frequency, not raw word count -
        // one verbose description shouldn't out-rank a term that actually
        // shows up across many specimens). Surfaces forest type, terrain,
        // soil and disturbance signals (e.g. "primary" vs "logged") that the
        // other charts don't capture.
        $habitatKeywords = $this->habitatKeywordCounts($base);

        $speciesRange = $topRangeSpecies->map(function ($row) use ($countryBreakdownByspecies) {
            $byCountry = [];
            foreach ($countryBreakdownByspecies[$row->scientific_name] ?? [] as $r) {
                $byCountry[$r->country] = (int) $r->count;
            }

            return [
                'scientific_name' => $row->scientific_name,
                'n_countries'     => (int) $row->n_countries,
                'count'           => (int) $row->count,
                'by_country'      => $byCountry,
            ];
        })->values();

        return [
            'total'               => $total,
            'no_coords'           => $noCoords,
            'with_coords'         => $total - $noCoords,
            'with_images'         => $base()->whereNotNull('sheet_thumbnail_path')->count(),
            'without_images'      => $base()->whereNull('sheet_thumbnail_path')->count(),
            'with_colour_corrected_images' => $base()
                ->whereHas('sourceImage', fn ($q) => $q->where('cc_decision', 'corrected'))
                ->count(),
            'n_species'           => $nSpecies,
            'n_families'          => $nFamilies,
            'n_collectors'        => $nCollectors,
            'n_countries'         => $nCountries,
            'earliest_year'       => $earliestYear,
            'latest_year'         => $latestYear,
            'by_collection_year'  => $byCollectionYear,
            'by_family'           => $byFamily,
            'by_species'          => $bySpecies,
            'by_collector'        => $byCollector,
            'by_country'          => $byCountry,
            'by_season'           => $bySeason,
            'by_season_year'      => $bySeasonYear,
            'species_watchlist'   => $speciesWatchlist,
            'species_range'       => $speciesRange,
            'habitat_keywords'    => $habitatKeywords,
        ];
    }

    // Tokenizes the (filtered) habitat column and returns the top 20 terms by
    // document frequency as an assoc array (word => count), same shape as
    // by_family/by_species above so the frontend can reuse its existing
    // Record<string, number> -> chart-data helper.
    private function habitatKeywordCounts(callable $base): array
    {
        $texts = $base()
            ->whereNotNull('habitat')
            ->whereRaw("TRIM(habitat) != ''")
            ->pluck('habitat');

        $stopwords = array_flip(self::HABITAT_STOPWORDS);
        $docFreq = [];
        foreach ($texts as $text) {
            $clean = preg_replace('/[^a-z\s-]/', ' ', strtolower($text));
            $words = array_unique(preg_split('/[\s-]+/', $clean, -1, PREG_SPLIT_NO_EMPTY));
            foreach ($words as $word) {
                if (strlen($word) < 3 || isset($stopwords[$word])) {
                    continue;
                }
                $docFreq[$word] = ($docFreq[$word] ?? 0) + 1;
            }
        }

        arsort($docFreq);

        return array_slice($docFreq, 0, 20, true);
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
                'image_path' => $this->signedUrl($sheet->sheet_thumbnail_path),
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
                    'image' => $this->signedUrl($sheet->sheet_thumbnail_path),
                ];
            });
        // 3. Return both sets of data in a single API call
        return response()->json([
            'gallery' => $galleryImages,
            'recent' => $recentSpecies
        ]);
    }
}