<?php

namespace App\Http\Controllers;

use App\Services\SpeciesCatalogService;
use Illuminate\Http\Request;

class IdentificationSpeciesController extends Controller
{
    public function __construct(private SpeciesCatalogService $catalog)
    {
    }

    public function index(Request $request)
    {
        if (!$this->catalog->exists()) {
            return response()->json([
                'error' => __('Species file not found.'),
            ], 404);
        }

        // The page only needs the names; trimming keeps the payload small.
        $response = response()->json(array_map(
            fn (array $entry) => ['species_name' => $entry['species_name']],
            $this->catalog->entries(),
        ));

        $response->headers->set('Cache-Control', 'private, max-age=3600');
        $response->setEtag(md5($response->getContent()));
        $response->isNotModified($request);

        return $response;
    }
}
