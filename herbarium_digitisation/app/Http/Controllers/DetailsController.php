<?php

namespace App\Http\Controllers;

use App\Models\HerbariumSheetEdit;
use App\Models\SpeciesDistributionModel;
use App\Services\UploadStorageService;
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
            // Needed to know whether the source image actually went through
            // colour correction - sheet_original_path/sheet_uncorrected_path
            // are never equal (one's an S3 key, the other a local upload
            // path), so that comparison can't tell us this on its own.
            ->leftJoin('extract_job_images', 'herbarium_sheets.source_image_id', '=', 'extract_job_images.image_id')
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
                'sheet_uncorrected_path',
                'extract_job_images.cc_decision as source_cc_decision',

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
            $plant->has_corrected_version = $plant->source_cc_decision === 'corrected'
                && $plant->sheet_uncorrected_path !== null;
            unset($plant->source_cc_decision);

            $plant->sheet_original_path = $plant->sheet_original_path
                ? Storage::disk('s3')->temporaryUrl($plant->sheet_original_path, now()->addMinutes(15))
                : ($plant->sheet_image_path ?? null);

            $plant->sheet_thumbnail_path = $plant->sheet_thumbnail_path
                ? Storage::disk('s3')->temporaryUrl($plant->sheet_thumbnail_path, now()->addMinutes(15))
                : $plant->sheet_original_path;

            // sheet_uncorrected_path is a path on the local upload disk (the
            // same raw stored_path extract_job_images uses), not an S3 key -
            // it has to be streamed through a route, not Storage::temporaryUrl().
            $plant->sheet_uncorrected_path = $plant->sheet_uncorrected_path
                ? route('herbarium-sheets.original-preview', ['sheetId' => $plant->sheet_id])
                : null;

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

    /**
     * Stream a sheet's true pre-colour-correction original from the local
     * upload disk, mirroring DigitisationController::imagePreview()'s
     * pattern - sheet_uncorrected_path is a local UploadStorageService path,
     * not an S3 key, so it can't be served via Storage::temporaryUrl().
     */
    public function originalPreview(string $sheetId, UploadStorageService $uploadStorage)
    {
        $path = DB::table('herbarium_sheets')
            ->where('sheet_id', $sheetId)
            ->value('sheet_uncorrected_path');

        if (!is_string($path) || $path === '') {
            return response()->json(['message' => 'Original image not available.'], 404);
        }

        $absolutePath = $uploadStorage->absolutePath($path);

        if (!file_exists($absolutePath)) {
            return response()->json(['message' => 'Original image file is missing on disk.'], 404);
        }

        return response()->file($absolutePath, [
            'Cache-Control' => 'no-store, no-cache, must-revalidate, max-age=0',
        ]);
    }
}