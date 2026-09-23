<?php

namespace App\Http\Controllers;

use App\Services\GeonamePlaceLookupService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class GeonameLookupController extends Controller
{
    public function __construct(private GeonamePlaceLookupService $lookup)
    {
    }

    public function resolve(Request $request): JsonResponse
    {
        $request->validate([
            'name' => 'required|string|max:255',
            'country' => 'nullable|string|size:2',
        ]);

        $result = $this->lookup->resolve(
            $request->string('name')->toString(),
            $request->string('country')->toString() ?: 'MY',
        );

        return response()->json($result);
    }
}
