<?php

namespace App\Http\Controllers;

use App\Models\HerbariumSheetEdit;
use App\Models\SpeciesDistributionModel;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Inertia\Inertia;

class DetailsController extends Controller
{
    public function show(Request $request)
    {
        $sheetId = $request->query('sheet_id');

        if (!$sheetId) {
            Log::warning('plant-details: request missing sheet_id query param.');
        }

        $plant = DB::table('herbarium_sheets')
            // left join: a sheet with no (or a dangling) institution_id must
            // still come back so the page can render, rather than silently
            // vanishing behind an inner join - see the historical bug where
            // freshly-added sheets with institution_id left null just showed
            // "loading" forever because $plant came back null either way.
            ->leftJoin('institutions', 'herbarium_sheets.institution_id', '=', 'institutions.institution_id')
            ->select([
                'herbarium_sheets.sheet_id',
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

        if (!$plant && $sheetId) {
            Log::warning("plant-details: no herbarium sheet found for sheet_id={$sheetId}.");
        }

        $distributionModel = null;
        $editHistory = [];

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

            // Every field-level correction an annotator has saved against this
            // sheet (written by AnnotationController::syncToHerbariumSheet()),
            // newest first - the specimen's full edit trail.
            $editHistory = HerbariumSheetEdit::where('sheet_id', $plant->sheet_id)
                ->with('editor:user_id,name')
                ->orderByDesc('edited_at')
                ->get()
                ->map(fn (HerbariumSheetEdit $edit) => [
                    'editedAt' => $edit->edited_at?->format('Y-m-d H:i:s'),
                    'editedByName' => $edit->editor?->name,
                    'changes' => $edit->changes,
                ]);
        }

        return Inertia::render('user/plantdetail', [
            'plant' => $plant,
            'distributionModel' => $distributionModel,
            'editHistory' => $editHistory,
        ]);
    }
}