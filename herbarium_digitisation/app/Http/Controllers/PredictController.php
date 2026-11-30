<?php

namespace App\Http\Controllers;

use Illuminate\Database\Eloquent\Collection as EloquentCollection;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use App\Concerns\SignsS3Urls;
use App\Models\AuditLog;
use App\Models\JobStatus;
use App\Models\IdentificationRequest;
use App\Jobs\ProcessIdentificationJob;
use App\Services\PlantSpeciesResolutionService;
use App\Services\SpeciesResolution;


class PredictController extends Controller
{
    use SignsS3Urls;

    public function __construct(private PlantSpeciesResolutionService $speciesResolver)
    {
    }

    public function identify(Request $request)
    {
        $request->validate(['file' => ['required', 'file', 'mimes:jpg,jpeg,png,tiff,tif', 'max:51200']]);

        $path = $request->file('file')->store('identification_pipeline/uploads', 's3');

        // The s3 disk has 'throw' => false, so a failed write (e.g. SeaweedFS
        // volumes read-only because the host disk is full) returns false
        // instead of throwing. Fail here rather than queue a doomed job.
        if ($path === false) {
            Log::error('Identification upload failed: could not write image to s3 disk');

            return response()->json([
                'error' => __('Image storage is unavailable (upload failed). Please try again later.'),
            ], 503);
        }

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
        $identification = IdentificationRequest::visibleTo(Auth::user())->findOrFail($id);

        if ($identification->status !== 'failed' && !$identification->is_stuck) {
            return response()->json([
                'error' => __('Only failed or stuck jobs can be retried.'),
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
        // Any botanist (route middleware) may view any submission, e.g. from a species page;
        // only the owner or a senior may confirm/override it (confirmIdentification uses visibleTo).
        $request = IdentificationRequest::with('predictions')->findOrFail($id);
        $user = Auth::user();

        return response()->json([
            ...$request->toArray(),
            'can_edit' => $request->user_id === $user->getKey() || $user->canViewSharedJobs(),
            'predictions' => $this->predictionsWithTraits($request->predictions),
            'heatmap_url' => $request->heatmap_path
                ? $this->signedUrl($request->heatmap_path)
                : null,
        ]);
    }

    /**
     * Attach each predicted species' morphological traits (from the catalog)
     * so the result card can show them. Species not in the catalog get [].
     */
    private function predictionsWithTraits(EloquentCollection $predictions): array
    {
        $plants = $predictions->values()->map(fn ($p) => $this->speciesResolver->findByName((string) $p->species));

        EloquentCollection::make($plants->filter()->values())
            ->load('traits:attribute_id,name,category');

        return $predictions->values()->map(function ($prediction, $i) use ($plants) {
            $traits = $plants[$i]?->traits
                ->sortBy([['category', 'asc'], ['name', 'asc']])
                ->map(fn ($trait) => ['name' => $trait->name, 'category' => $trait->category])
                ->values()
                ->all();

            return [...$prediction->toArray(), 'traits' => $traits ?? []];
        })->all();
    }

    public function confirmIdentification(Request $request)
    {
        $request->validate([
            'request_id' => 'required|integer',
            'corrected_species' => 'required|string'
        ]);

        $job = IdentificationRequest::visibleTo(Auth::user())->findOrFail($request->request_id);

        if ($job->is_corrected && ! Auth::user()->canChangeConfirmedSpecies()) {
            return response()->json([
                'success' => false,
                'error' => __('Only senior botanists or admins can change a confirmed species.'),
            ], 403);
        }

        $resolution = $this->speciesResolver->resolveForConfirmation(
            trim($request->corrected_species),
            $job->predicted_species,
        );

        if ($resolution === null) {
            return response()->json([
                'success' => false,
                'error' => __('Species name not recognised in the World Flora Online registry.'),
            ], 422);
        }

        $before = ['species' => $job->corrected_species ?? $job->predicted_species, 'is_corrected' => (bool) $job->is_corrected];
        $wasConfirmed = (bool) $job->is_corrected;

        $job->corrected_species = $resolution->species->scientific_name;

        $job->correction_note = $resolution->note;

        $job->is_corrected = true;

        $job->status = 'corrected';

        $job->corrected_by = Auth::id();

        $job->corrected_at = now();

        $job->save();

        AuditLog::record($wasConfirmed ? 'species.overridden' : 'species.confirmed', 'identification_request', $job->id, $before, [
            'species' => $job->corrected_species, 'is_corrected' => true,
        ]);

        return response()->json([
            'success' => true,
            'species' => $resolution->species->scientific_name,
            'note' => $resolution->note,
            'message' => $this->confirmationMessage($resolution, trim($request->corrected_species)),
        ]);
    }

    /**
     * Human-readable message describing which branch of species resolution
     * fired, for display in the frontend confirmation alert.
     */
    private function confirmationMessage(SpeciesResolution $resolution, string $submitted): string
    {
        $name = $resolution->species->scientific_name;

        return match ($resolution->note) {
            SpeciesResolution::NEW_SPECIES => "New species '{$name}' added to the database.",
            SpeciesResolution::EXISTING_MATCH => "Saved under existing species '{$name}'.",
            SpeciesResolution::SYNONYM_OF_PREDICTION => "'{$submitted}' is a synonym of the predicted species. Saved under the accepted name '{$name}'.",
            SpeciesResolution::SYNONYM_OF_OTHER => "'{$submitted}' is a synonym of '{$name}'. Saved under that accepted name.",
            default => 'Species confirmation saved successfully.',
        };
    }
}
