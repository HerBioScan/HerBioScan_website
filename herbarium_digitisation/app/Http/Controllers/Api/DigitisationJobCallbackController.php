<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Jobs\IngestSegmentationComponentsJob;
use App\Jobs\PersistSegmentedArtifactsJob;
use App\Models\ExtractJob;
use App\Services\ComponentIngestService;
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
    ) {
    }

    /**
     * Receive a status callback from the HerbaScan microservice.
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

        // A completion that was refused (the job already failed) must not import results. A replay on
        // an already-completed job is refused too, but must still run, so check the job's own status.
        if ($internalStatus === 'completed' && $job->status === 'completed') {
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
            // HerbaScan and replace existing rows so DB measurements stay complete.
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

            $artifactsToProcess = [];

            if (!empty($validated['result_artifacts']) && is_array($validated['result_artifacts'])) {
                $artifactsToProcess = $validated['result_artifacts'];
            } elseif (!empty($validated['result_files']) && is_array($validated['result_files'])) {
                $artifactsToProcess = $this->buildSegmentationArtifactsFromResultFiles($validated['result_files']);
            }

            if (!empty($artifactsToProcess)) {
                // Downloading/storing each artifact is slow I/O (one HTTP call per
                // image). Queued so this request can return immediately instead of
                // risking PHP's max_execution_time on jobs with many output images.
                PersistSegmentedArtifactsJob::dispatch($job->getKey(), $artifactsToProcess)
                    ->onQueue('default');
            }

            // Segmentation components for the review page. Queued, and idempotent per
            // sheet, so a replayed callback is harmless.
            $componentFiles = ComponentIngestService::componentFiles($validated['result_files'] ?? []);
            if ($componentFiles !== []) {
                try {
                    IngestSegmentationComponentsJob::dispatch($job->getKey(), $componentFiles);
                } catch (\Throwable $e) {
                    Log::error('DigitisationJobCallbackController: failed to queue component ingest', [
                        'job_id' => $job->external_job_id,
                        'error' => $e->getMessage(),
                    ]);
                }
            }
        }

        return response()->json(['message' => 'OK'], 200);
    }

    /**
     * HerbaScan sends result_files (flat path list) instead of result_artifacts.
     * Filter to image files (segmentation crops, Overlays/, etc. — any output
     * image, not just paths containing "segmentation") and convert to the
     * artifact format expected by DigitisationOutputArtifactService.
     *
     * @param  string[]  $resultFiles
     * @return array<int, array<string, mixed>>
     */
    private function buildSegmentationArtifactsFromResultFiles(array $resultFiles): array
    {
        $mimeByExt = [
            'jpg'  => 'image/jpeg',
            'jpeg' => 'image/jpeg',
            'png'  => 'image/png',
        ];

        $artifacts = [];

        foreach ($resultFiles as $file) {
            if (!is_string($file) || trim($file) === '') {
                continue;
            }

            $ext = strtolower(pathinfo($file, PATHINFO_EXTENSION));
            if (!isset($mimeByExt[$ext])) {
                continue;
            }

            $artifacts[] = [
                'path'       => $file,
                'kind'       => null,
                'media_type' => 'image',
                'extension'  => $ext,
                'mime_type'  => $mimeByExt[$ext],
                'size_bytes' => null,
            ];
        }

        return $artifacts;
    }
}
