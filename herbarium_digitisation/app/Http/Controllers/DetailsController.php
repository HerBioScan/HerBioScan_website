<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;

class DetailsController extends Controller
{
    public function show(Request $request)
    {
        $name = $request->query('scientific_name');

        $plant = DB::table('plant_species')
            ->where('scientific_name', $name)
            ->first();

        return Inertia::render('user/plantdetail', [
            'plant' => $plant
        ]);
    }
}