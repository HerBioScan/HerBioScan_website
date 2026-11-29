<?php

namespace App\Http\Controllers;

use App\Models\PlantSpecies;
use App\Models\SpeciesAttribute;
use App\Services\PlantMeasurementAggregationService;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Inertia\Inertia;

/**
 * /species/compare?a={plantId}&b={plantId}: two species side by side (Panel C of the paper figure).
 *
 * Measured block: Herbascan's mask-based plant_measurements of the species' whole leaves (the same
 * source and statistics as the leaf comparison on /species/{id}), optionally restricted to sheets of
 * ?region[]=... Cutouts: a few whole leaves near the species' median area, one per sheet. Descriptions
 * block (config features.species_descriptions, off by default): the species' recorded characters from
 * species_attributes; these are literature data, never measured.
 */
class SpeciesCompareController extends Controller
{
    /** Cutouts shown per species. */
    private const CUTOUTS = 4;

    /** A cutout whose outline area is further than this from the measured area is only a fragment of the leaf. */
    private const OUTLINE_TOLERANCE = 0.1;

    public function __construct(private PlantMeasurementAggregationService $measurements) {}

    public function show(Request $request)
    {
        $verified = $request->boolean('verified');
        $regions = collect($request->query('region', []))
            ->filter(fn ($value) => is_string($value) && trim($value) !== '')
            ->map(fn ($value) => trim($value))
            ->unique()->values();

        $ids = [$this->plantId($request->query('a')), $this->plantId($request->query('b'))];
        $plants = collect($ids)->map(fn ($id) => $id === null ? null : PlantSpecies::find($id, ['plant_id', 'scientific_name']));

        // a slot given but not found, or the same species twice: nothing to compare, say why
        $problem = null;
        if ($ids[0] !== null && $ids[0] === $ids[1]) {
            $problem = 'same';
            $plants = collect([null, null]);
        } elseif (collect($ids)->contains(fn ($id, $slot) => $id !== null && $plants[$slot] === null)) {
            $problem = 'unknown';
        }

        $allLeaves = $plants->map(fn ($plant) => $plant ? $this->measurements->leavesForPlant($plant->plant_id, $verified) : collect());
        $cards = $plants->map(function ($plant, $slot) use ($allLeaves, $regions) {
            if (! $plant) {
                return null;
            }
            $leaves = $regions->isEmpty()
                ? $allLeaves[$slot]
                : $allLeaves[$slot]->filter(fn ($leaf) => $regions->contains($this->label($leaf, 'region')))->values();

            return [
                'plant_id' => $plant->plant_id,
                'scientific_name' => $plant->scientific_name,
                'stats' => $this->measurements->groupStatistics($leaves),
                'leaves' => $this->measurements->leafRecords($this->representative($leaves)),
            ];
        })->all();

        return Inertia::render('user/species-compare', [
            'a' => $ids[0],
            'b' => $ids[1],
            'cards' => $cards,
            'problem' => $problem,
            'species' => PlantSpecies::orderBy('scientific_name')->get(['plant_id', 'scientific_name']),
            'regions' => $regions->all(),
            'regionOptions' => $this->regionOptions($allLeaves),
            'verifiedOnly' => $verified,
            'descriptions' => config('features.species_descriptions') && $problem === null ? $this->descriptions($plants) : null,
        ]);
    }

    private function plantId(mixed $value): ?int
    {
        return is_string($value) && ctype_digit($value) ? (int) $value : null;
    }

    private function label(object $leaf, string $field): ?string
    {
        return trim((string) $leaf->{$field}) ?: null;
    }

    /**
     * Every region the two species have whole leaves in, with each species' count, biggest first.
     *
     * @return list<array{value: string, leaves: array{0: int, 1: int}}>
     */
    private function regionOptions(Collection $allLeaves): array
    {
        $counts = [];
        foreach ($allLeaves as $slot => $leaves) {
            foreach ($leaves->where('component_type', 'leaf_whole') as $leaf) {
                if ($region = $this->label($leaf, 'region')) {
                    $counts[$region] ??= [0, 0];
                    $counts[$region][$slot]++;
                }
            }
        }
        uasort($counts, fn ($x, $y) => array_sum($y) <=> array_sum($x));

        return collect($counts)->map(fn ($leaves, $value) => ['value' => (string) $value, 'leaves' => $leaves])->values()->all();
    }

    /**
     * Whole leaves that stand for the species: measured, drawable, outline matching the mask, the ones
     * nearest the median area, one per sheet. Shown largest first.
     */
    private function representative(Collection $leaves): Collection
    {
        $measured = $leaves->where('component_type', 'leaf_whole')->whereNotNull('measurement_id')->whereNotNull('area');
        if ($measured->isEmpty()) {
            return collect();
        }
        $median = (float) $measured->pluck('area')->map(fn ($area) => (float) $area)->median();

        return $measured
            ->filter(fn ($leaf) => (float) $leaf->outline_area > 0 && abs((float) $leaf->area / (float) $leaf->outline_area - 1) <= self::OUTLINE_TOLERANCE)
            ->sortBy(fn ($leaf) => abs((float) $leaf->area - $median))
            ->unique('sheet_id')
            ->take(self::CUTOUTS)
            ->sortByDesc(fn ($leaf) => (float) $leaf->area)
            ->values();
    }

    /**
     * One row per character category, in the order of the attribute vocabulary, with each species' values
     * (empty = not recorded). differs only when both species have the category recorded and the sets differ.
     *
     * @return list<array{category: string, values: array{0: list<string>, 1: list<string>}, differs: bool}>|null
     */
    private function descriptions(Collection $plants): ?array
    {
        if ($plants->contains(null)) {
            return null;
        }
        $perPlant = $plants->map(fn ($plant) => $plant->traits()->orderBy('species_attributes.attribute_id')->get(['species_attributes.name', 'species_attributes.category']));
        $categories = SpeciesAttribute::orderBy('attribute_id')->pluck('category')->filter()->unique()->values();

        return $categories->map(function ($category) use ($perPlant) {
            // "leaf apex acuminate" in category "leaf apex" -> "acuminate"
            $values = $perPlant->map(fn ($traits) => $traits->where('category', $category)
                ->map(fn ($trait) => trim(substr($trait->name, strlen($category))))->sort()->values()->all())->all();

            return [
                'category' => $category,
                'values' => $values,
                'differs' => $values[0] !== [] && $values[1] !== [] && $values[0] !== $values[1],
            ];
        })->all();
    }
}
