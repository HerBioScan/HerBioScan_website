<?php

namespace App\Services;

use App\Models\PlantMeasurement;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

class PlantMeasurementAggregationService
{
    /**
     * Species-wide averages, grouped by component_type, for each given plant_id.
     *
     * @param array<int> $plantIds
     * @return array<int, array<string, array{count:int,avg_perimeter:float,avg_area:float,avg_aspect_ratio:float}>>
     */
    public function averagesByPlantIds(array $plantIds): array
    {
        if (empty($plantIds)) {
            return [];
        }

        return $this->rows(fn ($query) => $query->whereIn('hs.plant_id', $plantIds))
            ->groupBy('plant_id')
            ->map(fn ($rows) => $this->averageByComponentType($rows))
            ->all();
    }

    /**
     * Per-sheet averages, grouped by component_type, for each given sheet_id.
     *
     * @param array<int> $sheetIds
     * @return array<int, array<string, array{count:int,avg_perimeter:float,avg_area:float,avg_aspect_ratio:float}>>
     */
    public function averagesBySheetIds(array $sheetIds): array
    {
        if (empty($sheetIds)) {
            return [];
        }

        return $this->rows(fn ($query) => $query->whereIn('hs.sheet_id', $sheetIds))
            ->groupBy('sheet_id')
            ->map(fn ($rows) => $this->averageByComponentType($rows))
            ->all();
    }

    /**
     * Per-sample measurements, grouped by component_type, for each given sheet_id.
     *
     * @param array<int> $sheetIds
     * @return array<int, array<string, array{component_name:?string,perimeter:?float,area:?float,aspect_ratio:?float}>>
     */
    public function samplesBySheetIds(array $sheetIds): array
    {
        if (empty($sheetIds)) {
            return [];
        }

        return $this->rows(fn ($query) => $query->whereIn('hs.sheet_id', $sheetIds))
            ->groupBy('sheet_id')
            ->map(function ($rows) {
                return $rows->keyBy('component_type')->map(fn ($row) => [
                    'component_name' => $row->component_name,
                    'perimeter' => $row->perimeter !== null ? (float) $row->perimeter : null,
                    'area' => $row->area !== null ? (float) $row->area : null,
                    'aspect_ratio' => $row->aspect_ratio !== null ? (float) $row->aspect_ratio : null,
                ])->all();
            })
            ->all();
    }

    /**
     * Min/max of the per-plant averages for each component_type, across every
     * species in the system (not just a filtered page). Used to size the
     * gallery's measurement-range sliders without pulling every species'
     * averages into PHP on every request.
     *
     * @return array<string, array{avg_perimeter: array{min:float,max:float}, avg_area: array{min:float,max:float}, avg_aspect_ratio: array{min:float,max:float}}>
     */
    public function globalBoundsByComponentType(): array
    {
        return Cache::remember('species-gallery:measurement-bounds', now()->addMinutes(5), function () {
            return $this->computeGlobalBoundsByComponentType();
        });
    }

    private function computeGlobalBoundsByComponentType(): array
    {
        $perPlantAverages = DB::table('plant_measurements as pm')
            ->joinSub(
                DB::table('extract_job_images')->selectRaw('job_id, MIN(image_id) as image_id')->groupBy('job_id'),
                'primary_img',
                'primary_img.job_id',
                '=',
                'pm.job_id',
            )
            ->join('extract_job_images as eji', 'eji.image_id', '=', 'primary_img.image_id')
            ->join('herbarium_sheets as hs', 'hs.source_image_id', '=', 'eji.image_id')
            ->tap(fn ($query) => PlantMeasurement::withoutDeletedComponents($query, 'pm'))
            ->selectRaw('hs.plant_id, pm.component_type, AVG(pm.perimeter) as avg_perimeter, AVG(pm.area) as avg_area, AVG(pm.aspect_ratio::double precision) as avg_aspect_ratio')
            ->groupBy('hs.plant_id', 'pm.component_type');

        $rows = DB::query()
            ->fromSub($perPlantAverages, 't')
            ->selectRaw(
                'component_type,
                MIN(avg_perimeter) as min_perimeter, MAX(avg_perimeter) as max_perimeter,
                MIN(avg_area) as min_area, MAX(avg_area) as max_area,
                MIN(avg_aspect_ratio) as min_aspect_ratio, MAX(avg_aspect_ratio) as max_aspect_ratio',
            )
            ->groupBy('component_type')
            ->get();

        return $rows->mapWithKeys(fn ($row) => [
            $row->component_type => [
                'avg_perimeter' => ['min' => round((float) $row->min_perimeter, 2), 'max' => round((float) $row->max_perimeter, 2)],
                'avg_area' => ['min' => round((float) $row->min_area, 2), 'max' => round((float) $row->max_area, 2)],
                'avg_aspect_ratio' => ['min' => round((float) $row->min_aspect_ratio, 2), 'max' => round((float) $row->max_aspect_ratio, 2)],
            ],
        ])->all();
    }

    /**
     * Every measurement row joined to its species/sheet, via the pipeline's one
     * representative image per job (lowest image_id) — mirrors the assumption
     * already baked into PlantMeasurementSeeder and DigitisationController::outputs().
     */
    private function rows(callable $constrain): \Illuminate\Support\Collection
    {
        $query = DB::table('plant_measurements as pm')
            ->joinSub(
                DB::table('extract_job_images')->selectRaw('job_id, MIN(image_id) as image_id')->groupBy('job_id'),
                'primary_img',
                'primary_img.job_id',
                '=',
                'pm.job_id',
            )
            ->join('extract_job_images as eji', 'eji.image_id', '=', 'primary_img.image_id')
            ->join('herbarium_sheets as hs', 'hs.source_image_id', '=', 'eji.image_id')
            ->tap(fn ($query) => PlantMeasurement::withoutDeletedComponents($query, 'pm'))
            ->select([
                'hs.plant_id',
                'hs.sheet_id',
                'pm.component_type',
                'pm.component_name',
                'pm.perimeter',
                'pm.area',
                'pm.aspect_ratio',
            ]);

        return collect($constrain($query)->get());
    }

    /**
     * @param \Illuminate\Support\Collection $rows
     * @return array<string, array{count:int,avg_perimeter:float,avg_area:float,avg_aspect_ratio:float}>
     */
    private function averageByComponentType(\Illuminate\Support\Collection $rows): array
    {
        return $rows->groupBy('component_type')
            ->map(fn ($group) => [
                'count' => $group->count(),
                'avg_perimeter' => round((float) $group->avg('perimeter'), 2),
                'avg_area' => round((float) $group->avg('area'), 2),
                'avg_aspect_ratio' => round($group->avg(fn ($row) => (float) $row->aspect_ratio), 2),
            ])
            ->all();
    }
}
