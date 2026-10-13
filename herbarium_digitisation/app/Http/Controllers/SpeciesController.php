<?php

namespace App\Http\Controllers;

use App\Models\HerbariumSheets;
use App\Models\IdentificationRequest;
use App\Models\PlantSpecies;
use App\Models\SpeciesAttribute;
use App\Services\PlantMeasurementAggregationService;
use App\Services\WfoSpeciesLookupService;
use Illuminate\Support\Facades\Storage;
use Inertia\Inertia;

class SpeciesController extends Controller
{
    public function __construct(
        private WfoSpeciesLookupService $wfoLookup,
        private PlantMeasurementAggregationService $measurements,
    ) {
    }

    public function index()
    {
        $species = PlantSpecies::query()
            ->with('traits:attribute_id')
            ->orderBy('scientific_name')
            ->get(['plant_id', 'scientific_name', 'sample_sheet_image_path', 'sample_field_photo_path']);

        $attributes = SpeciesAttribute::query()
            ->withCount('species')
            ->orderBy('category')
            ->orderBy('name')
            ->get(['attribute_id', 'name', 'category']);

        // Prefer the same generated sheet thumbnails the map page uses over the
        // (often large, externally-hosted) plant_species sample images.
        $thumbnailsByPlantId = HerbariumSheets::query()
            ->whereIn('plant_id', $species->pluck('plant_id'))
            ->whereNotNull('sheet_thumbnail_path')
            ->select('plant_id', 'sheet_thumbnail_path')
            ->get()
            ->groupBy('plant_id')
            ->map(fn ($sheets) => $sheets->first()->sheet_thumbnail_path);

        // Total digitised-sheet count per species (separate from the thumbnail
        // query above, which only counts sheets that HAVE a thumbnail).
        $sheetCountsByPlantId = HerbariumSheets::query()
            ->whereIn('plant_id', $species->pluck('plant_id'))
            ->selectRaw('plant_id, COUNT(*) as sheet_count')
            ->groupBy('plant_id')
            ->pluck('sheet_count', 'plant_id');

        $measurementAveragesByPlantId = $this->measurements->averagesByPlantIds($species->pluck('plant_id')->all());

        $species = $species->map(function ($plant) use ($thumbnailsByPlantId, $sheetCountsByPlantId, $measurementAveragesByPlantId) {
            $thumbnailPath = $thumbnailsByPlantId->get($plant->plant_id);
            $plant->thumbnail_url = $thumbnailPath
                ? Storage::disk('s3')->temporaryUrl($thumbnailPath, now()->addMinutes(15))
                : null;

            $plant->sheets_count = (int) ($sheetCountsByPlantId->get($plant->plant_id) ?? 0);
            $plant->measurements = $measurementAveragesByPlantId[$plant->plant_id] ?? [];
            $plant->attribute_ids = $plant->traits->pluck('attribute_id')->values()->all();
            $plant->unsetRelation('traits');

            return $plant;
        });

        $specimens = HerbariumSheets::query()
            ->with([
                'sourceImage.job:job_id,user_id',
                'sourceImage.job.user:user_id,name',
                'lastAnnotatedBy:user_id,name',
            ])
            ->orderByDesc('created_at')
            ->get([
                'sheet_id',
                'plant_id',
                'scientific_name',
                'collector_name',
                'locality',
                'country',
                'collection_date',
                'sheet_thumbnail_path',
                'sheet_original_path',
                'source_image_id',
                'created_at',
                'last_annotated_at',
                'last_annotated_by',
            ])
            ->map(function ($sheet) {
                $uploader = $sheet->sourceImage?->job?->user;

                return [
                    'sheet_id' => $sheet->sheet_id,
                    'plant_id' => $sheet->plant_id,
                    'scientific_name' => $sheet->scientific_name,
                    'collector_name' => $sheet->collector_name,
                    'locality' => $sheet->locality,
                    'country' => $sheet->country,
                    'collection_date' => $sheet->collection_date?->toIso8601String(),
                    'thumbnail_url' => $sheet->sheet_thumbnail_path
                        ? Storage::disk('s3')->temporaryUrl($sheet->sheet_thumbnail_path, now()->addMinutes(15))
                        : null,
                    'created_at' => $sheet->created_at?->toIso8601String(),
                    'uploaded_by_user_id' => $uploader?->user_id,
                    'uploaded_by_name' => $uploader?->name,
                    'last_annotated_at' => $sheet->last_annotated_at?->toIso8601String(),
                    'last_annotated_by_name' => $sheet->lastAnnotatedBy?->name,
                ];
            });

        return Inertia::render('user/species', [
            'species' => $species,
            'specimens' => $specimens,
            'attributes' => $attributes,
        ]);
    }

    public function show($plantId)
    {
        $plant = PlantSpecies::find($plantId);

        if (!$plant) {
            return Inertia::render('user/species-detail', [
                'species' => null,
                'herbariumSheets' => [],
                'identificationRequests' => [],
                'synonyms' => null,
                'measurementAverages' => [],
            ]);
        }

        $sheets = HerbariumSheets::query()
            ->join('institutions', 'herbarium_sheets.institution_id', '=', 'institutions.institution_id')
            ->where('herbarium_sheets.plant_id', $plant->plant_id)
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
                'institutions.institution_name',
            ])
            ->get();

        $sampleMeasurementsBySheetId = $this->measurements->samplesBySheetIds($sheets->pluck('sheet_id')->all());

        $sheets = $sheets->map(function ($sheet) use ($sampleMeasurementsBySheetId) {
            $resolvedOriginal = $sheet->sheet_original_path
                ? Storage::disk('s3')->temporaryUrl($sheet->sheet_original_path, now()->addMinutes(15))
                : ($sheet->sheet_image_path ?? null);

            $sheet->sheet_thumbnail_path = $sheet->sheet_thumbnail_path
                ? Storage::disk('s3')->temporaryUrl($sheet->sheet_thumbnail_path, now()->addMinutes(15))
                : $resolvedOriginal;

            $sheet->measurements = $sampleMeasurementsBySheetId[$sheet->sheet_id] ?? [];

            return $sheet;
        });

        // Reuse the first (most recent) sheet's already-signed thumbnail for the
        // hero image instead of the often-large plant_species sample image.
        $plant->thumbnail_url = $sheets->first()?->sheet_thumbnail_path;

        $binomial = $this->binomial($plant->scientific_name);

        $identifications = IdentificationRequest::query()
            ->with('user:user_id,name')
            ->where(function ($query) use ($binomial) {
                $query->where('predicted_species', 'like', $binomial . '%')
                    ->orWhere('corrected_species', 'like', $binomial . '%');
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
        $referenceImages = collect(glob(public_path('images/species/' . str_replace(' ', '_', $binomial) . '_*.png')) ?: [])
            ->map(fn ($file) => '/images/species/' . basename($file))
            ->sort(SORT_NATURAL)
            ->values();

        return Inertia::render('user/species-detail', [
            'species' => $plant,
            'referenceImages' => $referenceImages,
            'herbariumSheets' => $sheets,
            'identificationRequests' => $identifications,
            'synonyms' => $this->wfoLookup->check($plant->scientific_name),
            'measurementAverages' => $this->measurements->averagesByPlantIds([$plant->plant_id])[$plant->plant_id] ?? [],
        ]);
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
}
