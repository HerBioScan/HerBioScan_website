<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use App\Models\JobStatus;
use App\Models\IdentificationRequest;
use App\Jobs\ProcessIdentificationJob;
use App\Services\PlantSpeciesResolutionService;


class PredictController extends Controller
{

    public function __construct(private PlantSpeciesResolutionService $speciesResolver)
    {
    }

    public function identify(Request $request)
    {
        $request->validate(['file' => 'required|file']);

        $path = $request->file('file')->store('identification_pipeline/uploads', 's3');

        $identification = IdentificationRequest::create([
            'user_id'    => Auth::id(),
            'image_path' => $path,
            'status'     => 'pending',
        ]);

        ProcessIdentificationJob::dispatch($identification->id)
            ->onConnection('identification_database')
            ->onQueue('identification');

        ProcessIdentificationJob::pushNotification(
            $identification,
            'submitted',
            null,
            null,
            0,
        );

        return response()->json([
            'request_id' => $identification->id
        ]);
    }
    public function retry($id)
    {
        $identification = IdentificationRequest::where('user_id', Auth::id())->findOrFail($id);

        if ($identification->status !== 'failed' && !$identification->is_stuck) {
            return response()->json([
                'error' => 'Only failed or stuck jobs can be retried.',
            ], 422);
        }

        $identification->update([
            'status' => 'pending',
            'error_message' => null,
        ]);

        ProcessIdentificationJob::dispatch($identification->id)
            ->onConnection('identification_database')
            ->onQueue('identification');

        ProcessIdentificationJob::pushNotification(
            $identification,
            'submitted',
            null,
            null,
            0,
        );

        return response()->json([
            'request_id' => $identification->id
        ]);
    }

    public function status($id)
    {
        $request = IdentificationRequest::with('predictions')
            ->findOrFail($id);

        return response()->json([
            ...$request->toArray(),
            'heatmap_url' => $request->heatmap_path
                ? Storage::disk('s3')->temporaryUrl($request->heatmap_path, now()->addMinutes(15))
                : null,
        ]);
    }
    public function confirmIdentification(Request $request)
    {
        $request->validate([
            'request_id' => 'required|integer',
            'corrected_species' => 'required|string'
        ]);

        $resolved = $this->resolveSpecies(trim($request->corrected_species));

        if ($resolved === null) {
            return response()->json([
                'success' => false,
                'error' => 'Species name not recognized in the World Flora Online registry.',
            ], 422);
        }

        $job = IdentificationRequest::findOrFail($request->request_id);

        $job->corrected_species = $resolved;

        $job->is_corrected = true;

        $job->status = 'corrected';

        $job->corrected_by = Auth::id();

        $job->corrected_at = now();

        $job->save();

        return response()->json([
            'success' => true
        ]);
    }

    /**
     * Resolve a submitted species name to a canonical plant_species
     * scientific_name, delegating to PlantSpeciesResolutionService (also used
     * by the herbarium sheet ingestion path).
     */
    private function resolveSpecies(string $submitted): ?string
    {
        return $this->speciesResolver->resolveOrCreate($submitted)?->scientific_name;
    }
}
