<?php

namespace App\Http\Controllers;

use App\Models\SpeciesDistributionModel;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Inertia\Inertia;

class DetailsController extends Controller
{
    public function show(Request $request)
    {
        $sheetId = $request->query('sheet_id');

        $plant = DB::table('herbarium_sheets')
            ->join('institutions', 'herbarium_sheets.institution_id', '=', 'institutions.institution_id')
            ->select([
                'herbarium_sheets.plant_id',
                'scientific_name',
                'identified_as',
                'family_name',
                'collector_name',
                'locality',
                'country',
                'habitat',
                'plant_description',
                'collection_date',
                'modified_date',
                'sheet_image_path',
                'sheet_thumbnail_path',
                'sheet_original_path',

                'institutions.institution_name',
                'institutions.address'
            ])
            ->where('herbarium_sheets.sheet_id', $sheetId)
            ->first();

        $distributionModel = null;

        if ($plant) {
            $plant->sheet_original_path = $plant->sheet_original_path
                ? Storage::disk('s3')->temporaryUrl($plant->sheet_original_path, now()->addMinutes(15))
                : ($plant->sheet_image_path ?? null);

            $plant->sheet_thumbnail_path = $plant->sheet_thumbnail_path
                ? Storage::disk('s3')->temporaryUrl($plant->sheet_thumbnail_path, now()->addMinutes(15))
                : $plant->sheet_original_path;

            if ($plant->plant_id) {
                $model = SpeciesDistributionModel::where('plant_id', $plant->plant_id)->first();
                $distributionModel = $model?->toDistributionPayload(env('SDM_OUTPUTS_DISK', 'local'));
            }
        }

        return Inertia::render('user/plantdetail', [
            'plant' => $plant,
            'distributionModel' => $distributionModel,
        ]);
    }
}