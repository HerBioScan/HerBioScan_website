<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ExtractJob;
use App\Services\ColourCorrectionStateService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

class ColourCorrectionCallbackController extends Controller
{
    public function __construct(
        private readonly ColourCorrectionStateService $stateService,
    ) {
    }

    public function status(string $jobId, Request $request): JsonResponse
    {
        $validated = $request->validate([
            'status' => ['required', 'string'],
            'message' => ['sometimes', 'nullable', 'string'],
            'summary' => ['sometimes', 'nullable', 'array'],
            'images' => ['sometimes', 'nullable', 'array'],
            'images.*.stored_path' => ['required_with:images', 'string'],
            'images.*.filename' => ['sometimes', 'nullable', 'string'],
            'images.*.status' => ['sometimes', 'nullable', 'string'],
            'images.*.decision' => ['required_with:images', 'string', 'in:corrected,skipped,failed'],
            'images.*.corrected_path' => ['sometimes', 'nullable', 'string'],
            'images.*.reasons' => ['sometimes', 'nullable', 'array'],
            'images.*.metrics' => ['sometimes', 'nullable', 'array'],
        ]);

        $job = ExtractJob::where('external_job_id', $jobId)->first();

        if (!$job) {
            Log::warning('ColourCorrectionCallbackController: callback for unknown job', [
                'job_id' => $jobId,
            ]);

            return response()->json(['message' => 'Job not found, callback ignored.'], 200);
        }

        try {
            $this->stateService->applyCallback($job, $validated);
        } catch (\Throwable $e) {
            Log::error('ColourCorrectionCallbackController: callback handling failed', [
                'job_id' => $job->external_job_id,
                'error' => $e->getMessage(),
            ]);

            $job->update([
                'cc_status' => 'failed',
                'cc_failed_at' => now(),
            ]);
        }

        return response()->json(['message' => 'OK'], 200);
    }
}
