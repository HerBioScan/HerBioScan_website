<?php

namespace App\Http\Controllers;

use App\Models\PlantSpecies;
use App\Models\SpeciesDistributionModel;
use App\Support\ResilientCache;
use Illuminate\Http\JsonResponse;

class SpeciesDistributionController extends Controller
{
    public function index(): JsonResponse
    {
        // No signed URLs in this payload, so no expiry window to stay under
        // (unlike show() below) - this data only ever changes via sdm:publish,
        // hence the long TTL. Invalidated immediately by that command anyway;
        // the TTL is just a safety net.
        $payload = ResilientCache::remember(
            SpeciesDistributionModel::INDEX_CACHE_KEY,
            now()->addHour(),
            function () {
                $models = SpeciesDistributionModel::query()
                    ->whereNotNull('plant_id')
                    ->with('plantSpecies')
                    ->get();

                return $models->map(fn (SpeciesDistributionModel $model) => [
                    'plant_id' => $model->plant_id,
                    'species_binomial' => $model->species_binomial,
                    'ensemble_auc' => $model->ensemble_auc,
                    'ensemble_tss' => $model->ensemble_tss,
                ]);
            }
        );

        return response()->json($payload);
    }

    public function show(PlantSpecies $plant): JsonResponse
    {
        // 10 min, not the hour index() gets - toDistributionPayload() embeds
        // signed raster URLs valid for 15 min (its own now()->addMinutes(15)
        // calls), so this cache must expire before those do or a cached
        // response could hand out an already-expired raster URL. Same
        // reasoning as MapController's 10-minute window.
        $payload = ResilientCache::remember(
            SpeciesDistributionModel::showCacheKey($plant->plant_id),
            now()->addMinutes(10),
            function () use ($plant) {
                $model = SpeciesDistributionModel::where('plant_id', $plant->plant_id)->first();
                abort_unless($model !== null, 404, 'No distribution model for this species.');

                return $model->toDistributionPayload($this->disk());
            }
        );

        return response()->json($payload);
    }

    private function disk(): string
    {
        return env('SDM_OUTPUTS_DISK', 'local');
    }
}
