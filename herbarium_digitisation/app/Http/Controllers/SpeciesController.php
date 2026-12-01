<?php

namespace App\Http\Controllers;

use App\Concerns\SignsS3Urls;
use App\Models\HerbariumSheets;
use App\Models\IdentificationRequest;
use App\Models\OcrAnnotation;
use App\Models\PlantSpecies;
use App\Models\SpeciesAttribute;
use App\Services\PlantMeasurementAggregationService;
use App\Services\WfoSpeciesLookupService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Arr;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;

class SpeciesController extends Controller
{
    use SignsS3Urls;

    private const PAGE_SIZE = 10;

    // Grid-view "list mode" shows every row that matches the current filters
    // (no slicing); this caps how many rows that mode can ever pull per request.
    private const MAX_PER_PAGE = 1000;

    public function __construct(
        private WfoSpeciesLookupService $wfoLookup,
        private PlantMeasurementAggregationService $measurements,
    ) {}

    /** Sorts sheets that have no image at all after those that have one (false before true). */
    private const NO_IMAGE_SQL = '(COALESCE(sheet_thumbnail_path, sheet_original_path, sheet_image_path) IS NULL)';

    public function index(Request $request)
    {
        $tab = $request->query('tab') === 'specimens' ? 'specimens' : 'species';
        $perPage = max(1, min(self::MAX_PER_PAGE, (int) $request->query('per_page', self::PAGE_SIZE)));

        $attributes = SpeciesAttribute::query()
            ->withCount('species')
            ->orderBy('category')
            ->orderBy('name')
            ->get(['attribute_id', 'name', 'category']);

        $speciesResult = $tab === 'species'
            ? $this->paginatedSpecies($request, $perPage)
            : ['data' => [], 'meta' => $this->emptyMeta($perPage)];

        $specimensResult = $tab === 'specimens'
            ? $this->paginatedSpecimens($request, $perPage)
            : ['data' => [], 'meta' => $this->emptyMeta($perPage)];

        return Inertia::render('user/species', [
            'species' => $speciesResult['data'],
            'speciesMeta' => $speciesResult['meta'],
            'specimens' => $specimensResult['data'],
            'specimensMeta' => $specimensResult['meta'],
            'attributes' => $attributes,
            'speciesAttributeMap' => (object) $this->speciesAttributeMap(),
            'measurementBounds' => $this->measurements->globalBoundsByComponentType($request->boolean('verified')),
            'verifiedOnly' => $request->boolean('verified'),
        ]);
    }

    // Enough for a picker's dropdown to page through by typing a more specific query.
    private const SEARCH_LIMIT = 20;

    /**
     * Case-insensitive "contains" pattern for use with `LOWER(column) LIKE ?`.
     * PostgreSQL's LIKE is case-sensitive, so both sides are lowercased, and
     * LIKE wildcards in the user's input are escaped so they match literally.
     */
    private function likePattern(string $search): string
    {
        $escaped = addcslashes(mb_strtolower($search), '\\%_');

        return "%{$escaped}%";
    }

    /**
     * The full plant_species catalog (unlike AnnotationController::species(),
     * which only lists species that already have a sheet), for a species
     * picker that links a sheet to an existing catalog row by plant_id
     * rather than free-typed text - see SpeciesPicker.tsx.
     */
    public function search(Request $request): JsonResponse
    {
        $search = trim((string) $request->query('q', ''));

        $species = PlantSpecies::query()
            ->when($search !== '', fn ($q) => $q->whereRaw(
                'LOWER(scientific_name) LIKE ?',
                [$this->likePattern($search)],
            ))
            ->whereNotNull('scientific_name')
            ->orderBy('scientific_name')
            ->limit(self::SEARCH_LIMIT)
            ->get(['plant_id', 'scientific_name']);

        return response()->json($species->map(fn (PlantSpecies $plant) => [
            'plant_id' => $plant->plant_id,
            'scientific_name' => $plant->scientific_name,
        ])->values());
    }

    /**
     * Search + attribute filters run in SQL (indexed scientific_name, pivot
     * lookup). The measurement-range filter stays in PHP, same as before,
     * because it filters on a per-plant AVERAGE across sheets, not a raw
     * column - but it now only has to average the already-narrowed candidate
     * set instead of every species in the system.
     */
    private function paginatedSpecies(Request $request, int $perPage): array
    {
        $search = trim((string) $request->query('q', ''));
        $attributeIds = $this->toIntArray($request->query('attrs', []));
        $ranges = $this->parseRanges($request->query('ranges', []));
        $page = max(1, (int) $request->query('page', 1));
        $verified = $request->boolean('verified');

        $query = PlantSpecies::query()->with('traits:attribute_id');

        if ($search !== '') {
            $query->whereRaw('LOWER(scientific_name) LIKE ?', [$this->likePattern($search)]);
        }

        // Faceted semantics: OR within a category, AND across categories.
        // Uncategorised attributes each form their own group (plain AND).
        foreach ($this->groupAttributeIdsByCategory($attributeIds) as $groupIds) {
            $query->whereHas('traits', fn ($t) => $t->whereIn('species_attributes.attribute_id', $groupIds));
        }

        $candidates = $query->orderBy('scientific_name')
            ->get(['plant_id', 'scientific_name', 'sample_sheet_image_path', 'sample_field_photo_path']);

        // A range filter needs every candidate's averages to decide who
        // qualifies before pagination can be computed. Without one, only the
        // page actually being displayed needs averages, so that lookup is
        // deferred past the forPage() slice below.
        if (! empty($ranges)) {
            $measurementAverages = $this->measurements->averagesByPlantIds($candidates->pluck('plant_id')->all(), $verified);

            $candidates = $candidates->filter(function ($plant) use ($ranges, $measurementAverages) {
                $averages = $measurementAverages[$plant->plant_id] ?? [];

                foreach ($ranges as [$organ, $field, $min, $max]) {
                    $value = $averages[$organ][$field] ?? null;
                    if ($value === null || $value < $min || $value > $max) {
                        return false;
                    }
                }

                return true;
            })->values();
        }

        $total = $candidates->count();
        $pageItems = $candidates->forPage($page, $perPage)->values();

        if (empty($ranges)) {
            $measurementAverages = $this->measurements->averagesByPlantIds($pageItems->pluck('plant_id')->all(), $verified);
        }

        // One representative image per species, chosen deterministically so a card
        // shows the same specimen on every reload (see representativePreviews()).
        $thumbnailsByPlantId = $this->representativePreviews($pageItems->pluck('plant_id')->all());

        $sheetCountsByPlantId = HerbariumSheets::query()
            ->whereIn('plant_id', $pageItems->pluck('plant_id'))
            ->selectRaw('plant_id, COUNT(*) as sheet_count')
            ->groupBy('plant_id')
            ->pluck('sheet_count', 'plant_id');

        $data = $pageItems->map(function ($plant) use ($thumbnailsByPlantId, $sheetCountsByPlantId, $measurementAverages) {
            $plant->thumbnail_url = $thumbnailsByPlantId->get($plant->plant_id);
            $plant->sheets_count = (int) ($sheetCountsByPlantId->get($plant->plant_id) ?? 0);
            $plant->measurements = $measurementAverages[$plant->plant_id] ?? [];
            $plant->attribute_ids = $plant->traits->pluck('attribute_id')->values()->all();
            $plant->unsetRelation('traits');

            return $plant;
        })->values();

        return ['data' => $data, 'meta' => $this->meta($page, $perPage, $total)];
    }

    /**
     * The specimen sheets of one species, for the preview panel on a species card.
     * Loaded on demand (one request when a card is opened), newest first with the
     * same deterministic order as the card image, capped so the panel stays light.
     * `total` is the full count, so the panel can offer "view all".
     */
    public function specimens($plantId)
    {
        $limit = 30;

        $query = HerbariumSheets::query()->where('plant_id', (int) $plantId);
        $total = (clone $query)->count();

        $sheets = $query
            ->select('sheet_id', 'plant_id', 'scientific_name', 'collector_name', 'locality', 'country', 'collection_date', 'sheet_thumbnail_path', 'sheet_original_path', 'sheet_image_path')
            ->orderByRaw(self::NO_IMAGE_SQL)
            ->orderByRaw('collection_date DESC NULLS LAST')
            ->orderByDesc('sheet_id')
            ->limit($limit)
            ->get()
            ->map(fn ($sheet) => [
                'sheet_id' => $sheet->sheet_id,
                'plant_id' => $sheet->plant_id,
                'scientific_name' => $sheet->scientific_name,
                'collector_name' => $sheet->collector_name,
                'locality' => $sheet->locality,
                'country' => $sheet->country,
                'collection_date' => $sheet->collection_date,
                'thumbnail_url' => $sheet->sheet_thumbnail_path
                    ? $this->signedUrl($sheet->sheet_thumbnail_path)
                    : ($sheet->sheet_original_path
                        ? $this->signedUrl($sheet->sheet_original_path)
                        : $sheet->sheet_image_path),
            ])
            ->values();

        return response()->json(['data' => $sheets, 'total' => $total]);
    }

    /**
     * The preview image for each species' catalogue card, in one query for the
     * whole page (no per-card lookups).
     *
     * Rule: take the species' newest sheet (collection date descending, undated
     * last, then highest sheet id) that has a generated thumbnail. If none has
     * one, fall back to the newest sheet's original image, then its stored image
     * URL. Only the chosen image is signed. Species with no sheet image get null;
     * the card then falls back to the species' sample images and finally a
     * placeholder.
     *
     * @param  array<int, int>  $plantIds
     * @return \Illuminate\Support\Collection<int, string|null>  plant_id => URL
     */
    private function representativePreviews(array $plantIds)
    {
        return HerbariumSheets::query()
            ->whereIn('plant_id', $plantIds)
            ->select('plant_id', 'sheet_thumbnail_path', 'sheet_original_path', 'sheet_image_path')
            ->orderByRaw('collection_date DESC NULLS LAST')
            ->orderByDesc('sheet_id')
            ->get()
            ->groupBy('plant_id')
            ->map(function ($sheets) {
                if ($sheet = $sheets->first(fn ($s) => $s->sheet_thumbnail_path)) {
                    return $this->signedUrl($sheet->sheet_thumbnail_path);
                }
                if ($sheet = $sheets->first(fn ($s) => $s->sheet_original_path)) {
                    return $this->signedUrl($sheet->sheet_original_path);
                }

                return $sheets->first(fn ($s) => $s->sheet_image_path)?->sheet_image_path;
            });
    }

    private function paginatedSpecimens(Request $request, int $perPage): array
    {
        $search = trim((string) $request->query('q', ''));
        $mineOnly = $request->boolean('mine');
        $attributeIds = $this->toIntArray($request->query('attrs', []));
        $ranges = $this->parseRanges($request->query('ranges', []));
        $page = max(1, (int) $request->query('page', 1));
        $highlightSheetId = $request->query('highlight');
        $verified = $request->boolean('verified');
        $currentUserId = $request->user()?->user_id;

        $query = HerbariumSheets::query()
            ->with([
                'sourceImage.job:job_id,user_id',
                'sourceImage.job.user:user_id,name',
                'lastAnnotatedBy:user_id,name',
            ]);

        if ($mineOnly && $currentUserId) {
            $query->whereHas('sourceImage.job', fn ($j) => $j->where('user_id', $currentUserId));
        }

        if ($search !== '') {
            $query->where(function ($w) use ($search) {
                $pattern = $this->likePattern($search);
                $w->whereRaw('LOWER(scientific_name) LIKE ?', [$pattern])
                    ->orWhereRaw('LOWER(collector_name) LIKE ?', [$pattern]);
            });
        }

        // Attribute filter: sheets whose species satisfies the same faceted
        // rule as the species tab (OR within a category, AND across).
        foreach ($this->groupAttributeIdsByCategory($attributeIds) as $groupIds) {
            $query->whereIn('plant_id', fn ($q) => $q->select('plant_id')
                ->from('plant_species_attribute')
                ->whereIn('attribute_id', $groupIds));
        }

        // Measurement-range filter: compared against each sheet's OWN averages
        // (not its species'), so it has to be resolved in PHP before paginating.
        if (! empty($ranges)) {
            $sheetAverages = $this->measurements->averagesBySheetIds(
                (clone $query)->pluck('sheet_id')->all(),
                $verified,
            );

            $passingIds = collect($sheetAverages)->filter(function ($averages) use ($ranges) {
                foreach ($ranges as [$organ, $field, $min, $max]) {
                    $value = $averages[$organ][$field] ?? null;
                    if ($value === null || $value < $min || $value > $max) {
                        return false;
                    }
                }

                return true;
            })->keys()->all();

            $query->whereIn('sheet_id', $passingIds);
        }

        $query->orderByRaw(self::NO_IMAGE_SQL)->orderByDesc('created_at')->orderByDesc('sheet_id');

        // Jump straight to the page containing the just-saved specimen (the
        // annotation editor redirects here with ?highlight=<sheet_id>) instead
        // of landing on page 1 of an unrelated list.
        if ($highlightSheetId && ! $request->filled('page')) {
            $target = HerbariumSheets::query()
                ->selectRaw('sheet_id, created_at, '.self::NO_IMAGE_SQL.' as no_image')
                ->find($highlightSheetId);

            if ($target) {
                // the sheets listed before the target, in the order above
                $noImage = $target->no_image ? 'true' : 'false';
                $countBefore = (clone $query)->where(function ($w) use ($target, $noImage) {
                    $w->whereRaw(self::NO_IMAGE_SQL." < {$noImage}")
                        ->orWhere(function ($same) use ($target, $noImage) {
                            $same->whereRaw(self::NO_IMAGE_SQL." = {$noImage}")->where(function ($newer) use ($target) {
                                $newer->where('created_at', '>', $target->created_at)
                                    ->orWhere(fn ($tie) => $tie->where('created_at', $target->created_at)->where('sheet_id', '>', $target->sheet_id));
                            });
                        });
                })->count();

                $page = (int) floor($countBefore / $perPage) + 1;
            }
        }

        $total = (clone $query)->count();
        $sheets = $query->forPage($page, $perPage)->get([
            'sheet_id',
            'plant_id',
            'scientific_name',
            'collector_name',
            'locality',
            'country',
            'collection_date',
            'sheet_thumbnail_path',
            'sheet_original_path',
            'sheet_image_path',
            'source_image_id',
            'created_at',
            'last_annotated_at',
            'last_annotated_by',
        ]);

        // A sheet with an open (unsaved) draft annotation takes priority over
        // its "saved" history for the catalogue badge — it means someone has
        // edits in flight that haven't been pushed to this record yet.
        $draftSheetIds = OcrAnnotation::query()
            ->where('status', 'draft')
            ->whereIn('herbarium_sheet_id', $sheets->pluck('sheet_id'))
            ->distinct()
            ->pluck('herbarium_sheet_id')
            ->flip();

        $data = $sheets->map(function ($sheet) use ($draftSheetIds) {
            $uploader = $sheet->sourceImage?->job?->user;

            $reviewStatus = match (true) {
                $draftSheetIds->has($sheet->sheet_id) => 'draft',
                $sheet->last_annotated_at !== null => 'saved',
                default => 'pending',
            };

            return [
                'sheet_id' => $sheet->sheet_id,
                'plant_id' => $sheet->plant_id,
                'scientific_name' => $sheet->scientific_name,
                'collector_name' => $sheet->collector_name,
                'locality' => $sheet->locality,
                'country' => $sheet->country,
                'collection_date' => $sheet->collection_date?->toIso8601String(),
                'thumbnail_url' => $sheet->sheet_thumbnail_path
                    ? $this->signedUrl($sheet->sheet_thumbnail_path)
                    : ($sheet->sheet_original_path
                        ? $this->signedUrl($sheet->sheet_original_path)
                        : $sheet->sheet_image_path),
                'created_at' => $sheet->created_at?->toIso8601String(),
                'uploaded_by_user_id' => $uploader?->user_id,
                'uploaded_by_name' => $uploader?->name,
                'last_annotated_at' => $sheet->last_annotated_at?->toIso8601String(),
                'last_annotated_by_name' => $sheet->lastAnnotatedBy?->name,
                'review_status' => $reviewStatus,
            ];
        })->values();

        return ['data' => $data, 'meta' => $this->meta($page, $perPage, $total)];
    }

    public function show(Request $request, $plantId)
    {
        $verified = $request->boolean('verified');
        $plant = PlantSpecies::find($plantId);

        if (! $plant) {
            return Inertia::render('user/species-detail', [
                'species' => null,
                'herbariumSheets' => [],
                'identificationRequests' => [],
                'synonyms' => null,
                'measurementAverages' => [],
                'verifiedOnly' => $verified,
                'leafComparison' => null,
                'leafTrend' => null,
            ]);
        }

        $sheets = HerbariumSheets::query()
            // left join: sheets digitised through the pipeline have no institutions row, only the
            // free-text institution_name, and must still be listed
            ->leftJoin('institutions', 'herbarium_sheets.institution_id', '=', 'institutions.institution_id')
            ->where('herbarium_sheets.plant_id', $plant->plant_id)
            ->orderByRaw(self::NO_IMAGE_SQL)
            ->orderByDesc('herbarium_sheets.collection_date')
            ->select([
                'herbarium_sheets.sheet_id',
                'herbarium_sheets.scientific_name',
                'herbarium_sheets.identified_as',
                'herbarium_sheets.family_name',
                'herbarium_sheets.collector_name',
                'herbarium_sheets.locality',
                'herbarium_sheets.country',
                'herbarium_sheets.collection_date',
                'herbarium_sheets.sheet_thumbnail_path',
                'herbarium_sheets.sheet_original_path',
                'herbarium_sheets.sheet_image_path',
                DB::raw('COALESCE(herbarium_sheets.institution_name, institutions.institution_name) as institution_name'),
            ])
            ->get();

        $sampleMeasurementsBySheetId = $this->measurements->samplesBySheetIds($sheets->pluck('sheet_id')->all(), $verified);

        $sheets = $sheets->map(function ($sheet) use ($sampleMeasurementsBySheetId) {
            $resolvedOriginal = $sheet->sheet_original_path
                ? $this->signedUrl($sheet->sheet_original_path)
                : ($sheet->sheet_image_path ?? null);

            $sheet->sheet_thumbnail_path = $sheet->sheet_thumbnail_path
                ? $this->signedUrl($sheet->sheet_thumbnail_path)
                : $resolvedOriginal;

            $sheet->measurements = $sampleMeasurementsBySheetId[$sheet->sheet_id] ?? [];  // list: every measured leaf of the sheet

            return $sheet;
        });

        // Reuse the first (most recent) sheet's already-signed thumbnail for the
        // hero image instead of the often-large plant_species sample image.
        $plant->thumbnail_url = $sheets->first()?->sheet_thumbnail_path;

        $binomial = $this->binomial($plant->scientific_name);

        $identifications = IdentificationRequest::query()
            ->with('user:user_id,name')
            ->where(function ($query) use ($binomial) {
                $query->where('predicted_species', 'like', $binomial.'%')
                    ->orWhere('corrected_species', 'like', $binomial.'%');
            })
            ->get()
            ->filter(function ($request) use ($binomial) {
                $text = $request->corrected_species ?: $request->predicted_species;

                return $text && $this->binomial($text) === $binomial;
            })
            ->sortByDesc('created_at')
            ->values();

        // Reference figures/plates live in public/images/species as Genus_epithet_<n>.png.
        // ponytail: filesystem glob, no table; move to a DB column if captions/credits are needed.
        $referenceImages = collect(glob(public_path('images/species/'.str_replace(' ', '_', $binomial).'_*.png')) ?: [])
            ->map(fn ($file) => '/images/species/'.basename($file))
            ->sort(SORT_NATURAL)
            ->values();

        return Inertia::render('user/species-detail', [
            'species' => $plant,
            'referenceImages' => $referenceImages,
            'herbariumSheets' => $sheets,
            'identificationRequests' => $identifications,
            'synonyms' => $this->wfoLookup->check($plant->scientific_name),
            'measurementAverages' => $this->measurements->averagesByPlantIds([$plant->plant_id], $verified)[$plant->plant_id] ?? [],
            'verifiedOnly' => $verified,
            'leafComparison' => $this->leafComparison($request, $plant->plant_id, $verified),
            'leafTrend' => $this->leafTrend($request, $plant->plant_id, $verified),
        ]);
    }

    /** Default cutoff of the "Leaf size over time" view: sheets collected before it are "past", the rest "recent". */
    private const TREND_DEFAULT_SPLIT = 2000;

    /**
     * The "Leaf size over time" view. A sheet is one specimen, so its leaves are not independent: each
     * dated sheet becomes one point, the average area and perimeter of its measured whole leaves (partial
     * leaves excluded). Sheets are split by collection year, before ?trend_split=YYYY (historical) and
     * from it on (recent); a period's average is the mean of its sheets, so every specimen counts once,
     * and the change is the recent average against the historical one. When the default 2000 leaves one
     * period empty, the cutoff becomes the midpoint of the oldest and newest collection year. Leaves of
     * undated sheets are only counted.
     *
     * @return array<string, mixed>
     */
    private function leafTrend(Request $request, int $plantId, bool $verified): array
    {
        // a leaf without an area (unmeasured, or an empty value) is left out, never counted as 0
        $measured = $this->measurements->leavesForPlant($plantId, $verified)->whereNotNull('area');
        $dated = $measured->filter(fn ($leaf) => $leaf->collection_date !== null);

        $sheets = $dated->groupBy('sheet_id')->map(function ($leaves) {
            $collected = Carbon::parse($leaves->first()->collection_date);
            $perimeter = $leaves->avg('perimeter'); // skips nulls; null when none has one

            return [
                'sheet_id' => (int) $leaves->first()->sheet_id,
                'collected' => $collected->toDateString(),
                'year' => $collected->year,
                'leaves' => $leaves->count(),
                'exact_area' => $leaves->avg(fn ($leaf) => (float) $leaf->area), // unrounded, for the period averages
                'avg_area' => round($leaves->avg(fn ($leaf) => (float) $leaf->area), 2),
                'avg_perimeter' => $perimeter === null ? null : round($perimeter, 2),
            ];
        })->sortBy([['collected', 'asc'], ['sheet_id', 'asc']])->values();
        $years = $sheets->pluck('year')->unique()->sort()->values();

        $splits = fn (int $year) => $sheets->contains(fn ($sheet) => $sheet['year'] < $year) && $sheets->contains(fn ($sheet) => $sheet['year'] >= $year);
        $asked = (int) $request->input('trend_split');
        $split = match (true) {
            $asked >= 1700 && $asked <= 2100 => $asked,
            $years->count() < 2 => null,
            $splits(self::TREND_DEFAULT_SPLIT) => self::TREND_DEFAULT_SPLIT,
            default => intdiv($years->first() + $years->last() + 1, 2),
        };

        $period = fn (string $key, $group) => [
            'key' => $key,
            'from' => $group->min('year'),
            'to' => $group->max('year'),
            'sheets' => $group->count(),
            'leaves' => $group->sum('leaves'),
            'avg_area' => $group->isEmpty() ? null : round($group->avg('exact_area'), 2),
        ];
        $periods = $split === null ? [] : [
            $period('historical', $sheets->filter(fn ($sheet) => $sheet['year'] < $split)),
            $period('recent', $sheets->filter(fn ($sheet) => $sheet['year'] >= $split)),
        ];

        $before = $periods[0]['avg_area'] ?? null;
        $after = $periods[1]['avg_area'] ?? null;
        $change = $before !== null && $after !== null ? [
            'area' => round($after - $before, 2),
            'area_pct' => $before > 0 ? round(($after - $before) / $before * 100, 1) : null,
        ] : null;

        return [
            'split' => $split,
            'undated' => $measured->count() - $dated->count(),
            'periods' => $periods,
            'change' => $change,
            'sheets' => $sheets->map(fn ($sheet) => Arr::except($sheet, 'exact_area'))->all(),
        ];
    }

    /**
     * The "Leaf comparison" view: the species' pipeline-segmented leaves grouped by region or country
     * (?compare_by=region|country; region when any sheet has one), at most two groups side by side
     * (?compare[]=Peninsular Malaysia&compare[]=Sarawak; the two with most whole leaves when none is
     * given). ?country=Malaysia keeps only the leaves of sheets from that country, which is what lets two
     * regions of one country be compared. The grid of each group shows up to 4 representative whole leaves
     * (nearest the group's median mask-based area, one per sheet, the rule of the species compare page)
     * unless ?all=1, which lists every leaf, largest first; ?partial=1 then adds partial leaves (still
     * never averaged). The group statistics are over every leaf either way. The numbers are Herbascan's mask-based measurements
     * (plant_measurements), the polygon only draws the leaf; a leaf with no measurement is listed but left
     * out of the statistics. Each leaf is the leaf of its own image, so it carries that
     * sheet's region, locality and id; each group carries its statistics and the leaf records, with the
     * polygon and the image to cut each from.
     *
     * @return array<string, mixed>
     */
    private function leafComparison(Request $request, int $plantId, bool $verified): array
    {
        $partial = $request->boolean('partial');
        $showAll = $request->boolean('all');
        $allLeaves = $this->measurements->leavesForPlant($plantId, $verified, $partial);
        $label = fn ($leaf, string $field) => trim((string) $leaf->{$field}) ?: null;
        // every value of a field with its whole-leaf and sheet counts, biggest first
        $choices = fn ($leaves, string $field) => $leaves->where('component_type', 'leaf_whole')
            ->groupBy(fn ($leaf) => $label($leaf, $field) ?? '')
            ->forget('')
            ->map(fn ($group, $value) => ['value' => (string) $value, 'leaves' => $group->count(), 'sheets' => $group->pluck('sheet_id')->unique()->count()])
            ->sortByDesc('leaves')
            ->values()
            ->all();

        // the secondary filter: one country's sheets only
        $country = trim((string) $request->input('country')) ?: null;
        $leaves = $country === null ? $allLeaves : $allLeaves->filter(fn ($leaf) => $label($leaf, 'country') === $country)->values();

        $options = [
            'country' => $choices($allLeaves, 'country'), // all of them, so the country can be switched
            'region' => $choices($leaves, 'region'),       // the regions inside the chosen country
        ];
        $by = match ($request->input('compare_by')) {
            'country' => 'country',
            'region' => 'region',
            default => $choices($allLeaves, 'region') !== [] ? 'region' : 'country',
        };
        $choosable = $by === 'country' ? $options['country'] : $options['region'];

        $selected = collect($request->input('compare', []))
            ->filter(fn ($value) => is_string($value) && trim($value) !== '')
            ->map(fn ($value) => trim($value))
            ->unique()
            ->take(2)
            ->values();
        if ($selected->isEmpty()) {
            $selected = collect($choosable)->pluck('value')->take(2);
        }

        $groups = $selected->map(function (string $value) use ($leaves, $by, $label, $showAll) {
            $inGroup = $leaves->filter(fn ($leaf) => $label($leaf, $by) === $value)->values();

            return [
                'value' => $value,
                // always over every leaf of the group, whatever the grid shows
                'stats' => $this->measurements->groupStatistics($inGroup),
                // the grid: up to 4 representative whole leaves, or every leaf with ?all=1
                'leaves' => $this->measurements->leafRecords($showAll ? $inGroup : $this->measurements->representativeLeaves($inGroup)),
                'total' => $inGroup->count(),
            ];
        })->all();

        // whole leaves whose sheet has neither country nor region: segmented, but in no group
        $unlocated = $allLeaves->where('component_type', 'leaf_whole')
            ->filter(fn ($leaf) => $label($leaf, 'country') === null && $label($leaf, 'region') === null);

        return [
            'by' => $by,
            'country' => $country,
            'partial' => $partial,
            'show_all' => $showAll,
            'unlocated' => ['leaves' => $unlocated->count(), 'sheets' => $unlocated->pluck('sheet_id')->unique()->count()],
            'options' => $options,
            'selected' => $selected->all(),
            'groups' => $groups,
        ];
    }

    /**
     * First two whitespace-separated tokens (genus + specific epithet), stripping
     * any trailing authorship (e.g. "Sloanea grandiflora Sm." -> "Sloanea grandiflora").
     * Matches the same convention used in PredictController::binomial().
     */
    private function binomial(string $name): string
    {
        $tokens = preg_split('/\s+/', trim($name));

        return implode(' ', array_slice($tokens, 0, 2));
    }

    /**
     * attrs arrives as a comma-separated string, e.g. "3,7,12".
     */
    private function toIntArray($raw): array
    {
        if (is_string($raw)) {
            $raw = $raw === '' ? [] : explode(',', $raw);
        }

        if (! is_array($raw)) {
            return [];
        }

        return array_values(array_unique(array_map('intval', $raw)));
    }

    /**
     * @param  int[]  $attributeIds
     * @return array<int, int[]> attribute ids grouped by category
     */
    private function groupAttributeIdsByCategory(array $attributeIds): array
    {
        if (empty($attributeIds)) {
            return [];
        }

        $groups = [];

        SpeciesAttribute::query()
            ->whereIn('attribute_id', $attributeIds)
            ->get(['attribute_id', 'category'])
            ->each(function ($attribute) use (&$groups) {
                $key = $attribute->category ?? 'uncategorised:'.$attribute->attribute_id;
                $groups[$key][] = (int) $attribute->attribute_id;
            });

        return array_values($groups);
    }

    /**
     * plant_id => attribute_id[] for every species, so the filter drawer can
     * work out which attribute combinations exist without a server round trip.
     */
    private function speciesAttributeMap(): array
    {
        return Cache::remember('species-gallery:attribute-map', now()->addMinutes(5), function () {
            return DB::table('plant_species_attribute')
                ->get(['plant_id', 'attribute_id'])
                ->groupBy('plant_id')
                ->map(fn ($rows) => $rows->pluck('attribute_id')->map(fn ($id) => (int) $id)->values()->all())
                ->all();
        });
    }

    /**
     * ranges arrives as a JSON-encoded string, e.g.
     * {"whole_leaf":{"avg_area":{"min":1,"max":5}}}.
     *
     * @return array<int, array{0: string, 1: string, 2: float, 3: float}>
     */
    private function parseRanges($raw): array
    {
        $result = [];

        if (is_string($raw)) {
            $raw = $raw === '' ? [] : (json_decode($raw, true) ?? []);
        }

        if (! is_array($raw)) {
            return $result;
        }

        foreach ($raw as $organ => $fields) {
            if (! is_array($fields)) {
                continue;
            }

            // whole_leaf is the pre-pipeline name of leaf_whole; old bookmarked URLs still use it.
            $organ = $organ === 'whole_leaf' ? 'leaf_whole' : $organ;

            foreach ($fields as $field => $range) {
                if (! is_array($range) || ! isset($range['min'], $range['max'])) {
                    continue;
                }

                $result[] = [(string) $organ, (string) $field, (float) $range['min'], (float) $range['max']];
            }
        }

        return $result;
    }

    private function meta(int $page, int $perPage, int $total): array
    {
        return [
            'page' => $page,
            'perPage' => $perPage,
            'total' => $total,
            'totalPages' => max(1, (int) ceil($total / $perPage)),
        ];
    }

    private function emptyMeta(int $perPage): array
    {
        return ['page' => 1, 'perPage' => $perPage, 'total' => 0, 'totalPages' => 1];
    }
}
