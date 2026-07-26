<?php

namespace App\Http\Controllers;

use App\Models\PlantSpecies;
use App\Models\SpeciesDistributionModel;
use Illuminate\Http\JsonResponse;

class SpeciesDistributionController extends Controller
{
    public function index(): JsonResponse
    {
        $models = SpeciesDistributionModel::query()
            ->whereNotNull('plant_id')
            ->with('plantSpecies')
            ->get();

        return response()->json($models->map(fn (SpeciesDistributionModel $model) => [
            'plant_id' => $model->plant_id,
            'species_binomial' => $model->species_binomial,
            'ensemble_auc' => $model->ensemble_auc,
            'ensemble_tss' => $model->ensemble_tss,
        ]));
    }

    public function show(PlantSpecies $plant): JsonResponse
    {
        $model = SpeciesDistributionModel::where('plant_id', $plant->plant_id)->first();
        abort_unless($model !== null, 404, 'No distribution model for this species.');

        return response()->json($model->toDistributionPayload($this->disk()));
    }

    private function disk(): string
    {
        return env('SDM_OUTPUTS_DISK', 'local');
    }
}
