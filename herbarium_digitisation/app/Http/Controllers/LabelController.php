<?php

namespace App\Http\Controllers;

use App\Models\HerbariumSheets;
use App\Models\LabelGeneration;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Inertia\Inertia;
use Inertia\Response;

class LabelController extends Controller
{
    /**
     * Show the label generator: a picker over existing sheets (mode 1) plus a
     * manual-entry form (mode 2), both filling the same pdf-lib template.
     *
     * Accepts an optional ?sheet_id= so a specimen's own page can deep-link
     * straight into the Generate tab with that sheet pre-selected, skipping
     * the picker modal.
     */
    public function index(Request $request): Response
    {
        $preselectedSheetId = $request->integer('sheet_id') ?: null;

        $specimens = HerbariumSheets::query()
            ->select([
                'sheet_id',
                'scientific_name',
                'collector_name',
                'locality',
                'country',
                'collection_date',
                'sheet_thumbnail_path',
                'source_image_id',
                'created_at',
            ])
            ->with(['sourceImage.job.user:user_id,name'])
            ->orderByDesc('created_at')
            ->get()
            ->map(fn (HerbariumSheets $sheet) => [
                'sheet_id' => $sheet->sheet_id,
                'scientific_name' => $sheet->scientific_name,
                'collector_name' => $sheet->collector_name,
                'locality' => $sheet->locality,
                'country' => $sheet->country,
                'collection_date' => $sheet->collection_date?->toIso8601String(),
                'thumbnail_url' => $sheet->sheet_thumbnail_path
                    ? Storage::disk('s3')->temporaryUrl($sheet->sheet_thumbnail_path, now()->addMinutes(15))
                    : null,
                'uploaded_by_name' => $sheet->sourceImage?->job?->user?->name,
                'created_at' => $sheet->created_at?->toIso8601String(),
            ]);

        return Inertia::render('user/labels', [
            'specimens' => $specimens,
            'preselectedSheetId' => $preselectedSheetId,
        ]);
    }

    /**
     * Read-only: the canonical field set for one sheet, for the mode-1 picker
     * to load into the same field-editing state the manual-entry form uses.
     * Deliberately does not create/touch an OcrAnnotation row — generating a
     * label is a print action, not a save/edit action.
     */
    public function sheetFields(HerbariumSheets $sheet): JsonResponse
    {
        return response()->json([
            'species' => $sheet->scientific_name ?? '',
            'genus' => $sheet->genus ?? '',
            'family' => $sheet->family_name ?? '',
            'vernacular_name' => $sheet->vernacular_name ?? '',
            'country' => $sheet->country ?? '',
            'region' => $sheet->region ?? '',
            'locality' => $sheet->locality ?? '',
            'elevation' => $sheet->elevation ?? '',
            'coordinates' => $sheet->coordinates ?? '',
            'institution' => $sheet->institution_name ?? '',
            'collector' => $sheet->collector_name ?? '',
            'collection_date' => $this->formatStoredCollectionDate($sheet),
            'habitat' => $sheet->habitat ?? '',
            'notes' => $sheet->plant_description ?? '',
        ]);
    }

    /**
     * collection_date is always a full DATETIME in the database (see
     * app/Support/PartialDate.php - there's no partial-date column type),
     * with day and/or month padded to a fixed placeholder when only known
     * to year or year-month precision. Reduce it back down using
     * collection_date_precision before handing it to the editor, so this
     * matches exactly what the date picker itself reads/writes
     * (resources/js/lib/collectionDate.ts) - returning the padded
     * "Y-m-d" as-is would silently present that placeholder day as real.
     */
    private function formatStoredCollectionDate(HerbariumSheets $sheet): string
    {
        if ($sheet->collection_date === null) {
            return '';
        }

        return match ($sheet->collection_date_precision) {
            'year' => $sheet->collection_date->format('Y'),
            'month' => $sheet->collection_date->format('Y-m'),
            default => $sheet->collection_date->format('Y-m-d'),
        };
    }

    /**
     * Log a label a user just downloaded from the browser. Generation itself
     * happens client-side (pdf-lib), so this is the only point the server
     * ever finds out a label was produced — called right after the download
     * succeeds, never before, so the history only reflects files the user
     * actually received.
     */
    public function logGeneration(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'sheet_id' => ['nullable', 'integer', 'exists:herbarium_sheets,sheet_id'],
            'species_name' => ['nullable', 'string', 'max:255'],
            'field_values' => ['required', 'array'],
            'size_preset' => ['required', 'string', 'max:32'],
            'output_width_mm' => ['required', 'numeric', 'min:1'],
            'output_height_mm' => ['required', 'numeric', 'min:1'],
        ]);

        $generation = LabelGeneration::create([
            'sheet_id' => $validated['sheet_id'] ?? null,
            'generated_by' => $request->user()->user_id,
            'species_name' => $validated['species_name'] ?? null,
            'field_values' => $validated['field_values'],
            'size_preset' => $validated['size_preset'],
            'output_width_mm' => $validated['output_width_mm'],
            'output_height_mm' => $validated['output_height_mm'],
        ]);

        return response()->json(['id' => $generation->generation_id], 201);
    }

    /**
     * List past label generations, most recent first, for the History screen.
     * Team-wide audit trail (same spirit as herbarium_sheet_edits), except for
     * users who can't view shared work (junior botanists): they only see the
     * labels they generated themselves.
     */
    public function history(Request $request): JsonResponse
    {
        $user = $request->user();

        $history = LabelGeneration::query()
            ->when(! $user->canViewSharedJobs(), fn ($q) => $q->where('generated_by', $user->user_id))
            ->with(['generatedByUser:user_id,name'])
            ->orderByDesc('generated_at')
            ->limit(200)
            ->get()
            ->map(fn (LabelGeneration $generation) => [
                'id' => $generation->generation_id,
                'sheetId' => $generation->sheet_id,
                'speciesName' => $generation->species_name,
                'generatedByName' => $generation->generatedByUser?->name,
                'generatedAt' => $generation->generated_at?->toIso8601String(),
                'sizePreset' => $generation->size_preset,
                'outputWidthMm' => $generation->output_width_mm,
                'outputHeightMm' => $generation->output_height_mm,
            ]);

        return response()->json(['history' => $history]);
    }
}
