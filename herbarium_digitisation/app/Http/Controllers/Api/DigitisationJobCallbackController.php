<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ExtractJob;
use App\Services\DigitisationOutputArtifactService;
use App\Services\DigitisationJobStateService;
use App\Services\ResultProcessingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

class DigitisationJobCallbackController extends Controller
{
    public function __construct(
        private readonly DigitisationJobStateService $stateService,
        private readonly ResultProcessingService $resultService,
        private readonly DigitisationOutputArtifactService $artifactService,
    ) {
    }

    /**
     * Receive a status callback from the LeafMachine2 microservice.
     *
     * This endpoint is protected by VerifyCallbackToken middleware — no
     * session or Fortify authentication is needed or performed here.
     *
     * Always returns 200 OK so the microservice does not retry on logical
     * errors (unknown status, already-terminal job).  Only genuine server
     * errors produce non-2xx responses.
     */
    public function status(string $jobId, Request $request): JsonResponse
    {
        $validated = $request->validate([
            'status'         => ['required', 'string'],
            'progress_step'  => ['sometimes', 'nullable', 'string', 'max:255'],
            'result_files'   => ['sometimes', 'nullable', 'array'],
            'result_files.*' => ['string'],
            'output_path'    => ['sometimes', 'nullable', 'string'],
            'error_message'  => ['sometimes', 'nullable', 'string'],
            'results_data'   => ['sometimes', 'nullable', 'array'],
            'results_data.*' => ['array'],
            'result_artifacts' => ['sometimes', 'nullable', 'array'],
            'result_artifacts.*.path' => ['required_with:result_artifacts', 'string'],
            'result_artifacts.*.kind' => ['sometimes', 'nullable', 'string'],
            'result_artifacts.*.media_type' => ['sometimes', 'nullable', 'string'],
            'result_artifacts.*.extension' => ['sometimes', 'nullable', 'string'],
            'result_artifacts.*.mime_type' => ['sometimes', 'nullable', 'string'],
            'result_artifacts.*.size_bytes' => ['sometimes', 'nullable', 'numeric'],
            'callback_payload_meta' => ['sometimes', 'nullable', 'array'],
            'callback_payload_meta.results_data_truncated' => ['sometimes', 'boolean'],
        ]);

        $job = ExtractJob::where('external_job_id', $jobId)->first();

        if (!$job) {
            // Return 200 — not 404 — so the microservice does not keep retrying
            Log::warning('DigitisationJobCallbackController: received callback for unknown job', [
                'job_id' => $jobId,
            ]);
            return response()->json(['message' => 'Job not found, callback ignored.'], 200);
        }

        // Normalise the raw microservice status — never trust it directly
        $internalStatus = $this->stateService->normalizeStatus($validated['status']);

        if ($internalStatus === null) {
            // Store the raw payload for debugging, return 200 to stop retries
            $job->update(['callback_payload' => $request->all()]);
            return response()->json(['message' => 'Unrecognised status, callback stored for review.'], 200);
        }

        $this->stateService->transition($job, $internalStatus, [
            'progress_step'    => $validated['progress_step'] ?? null,
            'result_files'     => $validated['result_files']  ?? null,
            'output_path'      => $validated['output_path']   ?? null,
            'error_message'    => $validated['error_message'] ?? null,
            'callback_payload' => $request->all(),
        ]);

        if ($internalStatus === 'completed') {
            $resultsData = is_array($validated['results_data'] ?? null)
                ? $validated['results_data']
                : [];

            $payloadMeta = is_array($validated['callback_payload_meta'] ?? null)
                ? $validated['callback_payload_meta']
                : [];

            $resultsDataTruncated = filter_var(
                $payloadMeta['results_data_truncated'] ?? false,
                FILTER_VALIDATE_BOOLEAN
            );

            if (!empty($resultsData)) {
                try {
                    $count = $this->resultService->saveMeasurementsFromJson($job, $resultsData);
                    Log::info('DigitisationJobCallbackController: saved measurements from callback', [
                        'job_id' => $job->external_job_id,
                        'count'  => $count,
                    ]);
                } catch (\Throwable $e) {
                    Log::error('DigitisationJobCallbackController: failed to save inline measurements', [
                        'job_id' => $job->external_job_id,
                        'error'  => $e->getMessage(),
                    ]);
                }
            }

            // When callback data is missing/truncated, fetch the authoritative CSV from
            // LeafMachine2 and replace existing rows so DB measurements stay complete.
            if ($resultsData === [] || $resultsDataTruncated) {
                try {
                    $records = $this->resultService->preview($job);
                    $count = $this->resultService->saveToDatabase($job, $records);

                    Log::info('DigitisationJobCallbackController: saved measurements via CSV fallback', [
                        'job_id' => $job->external_job_id,
                        'count' => $count,
                        'truncated' => $resultsDataTruncated,
                    ]);
                } catch (\Throwable $e) {
                    Log::error('DigitisationJobCallbackController: CSV fallback import failed', [
                        'job_id' => $job->external_job_id,
                        'error' => $e->getMessage(),
                    ]);
                }
            }

            if (!empty($validated['result_artifacts']) && is_array($validated['result_artifacts'])) {
                try {
                    $summary = $this->artifactService->persistSegmentedImagesFromCallback(
                        $job,
                        $validated['result_artifacts']
                    );

                    Log::info('DigitisationJobCallbackController: segmented artifacts persisted', [
                        'job_id' => $job->external_job_id,
                        'stored' => $summary['stored'],
                        'failed' => $summary['failed'],
                        'skipped' => $summary['skipped'],
                    ]);
                } catch (\Throwable $e) {
                    Log::error('DigitisationJobCallbackController: failed to persist segmented artifacts', [
                        'job_id' => $job->external_job_id,
                        'error' => $e->getMessage(),
                    ]);
                }
            }
        }

        return response()->json(['message' => 'OK'], 200);
    }
}
