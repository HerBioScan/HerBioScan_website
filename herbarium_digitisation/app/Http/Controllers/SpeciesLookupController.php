<?php

namespace App\Http\Controllers;

use App\Services\SpeciesCatalogService;
use App\Services\WfoSpeciesLookupService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class SpeciesLookupController extends Controller
{
    public function __construct(
        private WfoSpeciesLookupService $lookup,
        private SpeciesCatalogService $catalog,
    ) {
    }

    public function check(Request $request): JsonResponse
    {
        $request->validate(['name' => 'required|string|max:255']);

        $result = $this->lookup->check($request->string('name')->toString());

        $result['matches'] = collect($result['matches'])
            ->map(function (array $match) {
                $canonicalName = $match['status'] === 'SYNONYM' && !empty($match['accepted_name'])
                    ? $match['accepted_name'][0]['scientific_name']
                    : $match['scientific_name'];

                $covered = $this->catalog->findByBinomial($canonicalName);

                $match['model_covered'] = $covered !== null;
                $match['model_class_id'] = $covered['class_id'] ?? null;

                return $match;
            })
            ->all();

        return response()->json($result);
    }
}
