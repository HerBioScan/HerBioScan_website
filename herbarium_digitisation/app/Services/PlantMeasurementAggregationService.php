<?php

namespace App\Services;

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
