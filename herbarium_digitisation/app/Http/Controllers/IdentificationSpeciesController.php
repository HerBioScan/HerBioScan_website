<?php

namespace App\Http\Controllers;

use App\Services\SpeciesCatalogService;
use Illuminate\Http\Request;

class IdentificationSpeciesController extends Controller
{
    public function __construct(private SpeciesCatalogService $catalog)
    {
    }

    public function index()
    {
        if (!$this->catalog->exists()) {
            return response()->json([
                'error' => 'Species file not found.',
            ], 404);
        }

        return response()->json($this->catalog->entries());
    }
}
