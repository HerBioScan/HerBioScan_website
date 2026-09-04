<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use App\Models\JobStatus;
use App\Models\IdentificationRequest;
use App\Models\PlantSpecies;
use App\Jobs\ProcessIdentificationJob;
use App\Services\WfoSpeciesLookupService;


class PredictController extends Controller
{

    public function __construct(private WfoSpeciesLookupService $wfoLookup)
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
        $identification = IdentificationRequest::findOrFail($id);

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
     * scientific_name: (a) already exists -> use as-is, (b) is a WFO synonym
     * of something that already exists -> use the existing canonical name,
     * (c) otherwise register it as a new species, but only if WFO recognizes
     * the name at all (rejects typos/unrecognized names instead of polluting
     * the catalog).
     */
    private function resolveSpecies(string $submitted): ?string
    {
        $existing = $this->findPlantSpeciesByName($submitted);
        if ($existing) {
            return $existing->scientific_name;
        }

        $wfoResult = $this->wfoLookup->check($submitted);
        $matches = $wfoResult['matches'] ?? [];

        foreach ($matches as $match) {
            if (($match['status'] ?? null) !== 'SYNONYM') {
                continue;
            }

            foreach ($match['accepted_name'] ?? [] as $accepted) {
                $existing = $this->findPlantSpeciesByName($accepted['scientific_name']);
                if ($existing) {
                    return $existing->scientific_name;
                }
            }
        }

        if (empty($matches)) {
            return null;
        }

        $match = $matches[0];
        $newName = trim($match['scientific_name'] . ' ' . ($match['authorship'] ?? ''));

        $created = PlantSpecies::create([
            'scientific_name' => $newName,
            'sample_image_path' => null,
        ]);

        return $created->scientific_name;
    }

    private function findPlantSpeciesByName(string $name): ?PlantSpecies
    {
        $binomial = $this->binomial($name);
        if ($binomial === '') {
            return null;
        }

        return PlantSpecies::where('scientific_name', 'like', $binomial . '%')->first();
    }

    private function binomial(string $name): string
    {
        $tokens = preg_split('/\s+/', trim($name));
        return implode(' ', array_slice($tokens, 0, 2));
    }
}
