<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Jobs\ApplyResegmentResultJob;
use App\Models\ExtractJob;
use App\Services\ComponentIngestService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

/**
 * Herbascan's report on a re-segmentation request. Deliberately separate from the job status
 * callback: the job is already completed, and that callback would replace every measurement.
 * Protected by VerifyCallbackToken; always answers 200 for logical problems so Herbascan does not retry.
 */
class DigitisationResegmentCallbackController extends Controller
{
    public function __invoke(string $jobId, Request $request): JsonResponse
    {
        $validated = $request->validate([
            'request_id' => ['required', 'string', 'max:64'],
            'status' => ['required', 'string', 'in:completed,failed'],
            'result_files' => ['sometimes', 'nullable', 'array'],
            'result_files.*' => ['string'],
            'error_message' => ['sometimes', 'nullable', 'string'],
        ]);

        $job = ExtractJob::where('external_job_id', $jobId)->first();

        if (! $job) {
            Log::warning('DigitisationResegmentCallbackController: callback for unknown job', ['job_id' => $jobId]);

            return response()->json(['message' => 'Job not found, callback ignored.']);
        }

        ApplyResegmentResultJob::dispatch(
            $job->getKey(),
            $validated['request_id'],
            $validated['status'] === 'completed',
            ComponentIngestService::componentFiles($validated['result_files'] ?? []),
            $validated['error_message'] ?? null,
        );

        return response()->json(['message' => 'Accepted.'], 202);
    }
}
