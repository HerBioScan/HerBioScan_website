<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\PcdRetrainRun;
use App\Services\PcdRetrainRunStateService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

class PcdRetrainCallbackController extends Controller
{
    public function __construct(
        private readonly PcdRetrainRunStateService $stateService,
    ) {
    }

    /**
     * Receive a status callback from Herbascan's PCD retrain runner.
     *
     * Protected by VerifyCallbackToken middleware — no session or Fortify
     * authentication here. Always returns 200 OK so Herbascan does not
     * retry on logical errors (unknown run, already-terminal run).
     */
    public function status(string $runId, Request $request): JsonResponse
    {
        $validated = $request->validate([
            'status' => ['required', 'string'],
            'step' => ['sometimes', 'nullable', 'string', 'max:255'],
            'epoch' => ['sometimes', 'nullable', 'integer'],
            'total_epochs' => ['sometimes', 'nullable', 'integer'],
            'metrics' => ['sometimes', 'nullable', 'array'],
            'baseline_metrics' => ['sometimes', 'nullable', 'array'],
            'candidate_metrics' => ['sometimes', 'nullable', 'array'],
            'baseline_hash' => ['sometimes', 'nullable', 'string', 'max:64'],
            'candidate_weights_path' => ['sometimes', 'nullable', 'string'],
            'error_message' => ['sometimes', 'nullable', 'string'],
        ]);

        $run = PcdRetrainRun::where('external_run_id', $runId)->first();

        if (!$run) {
            Log::warning('PcdRetrainCallbackController: received callback for unknown run', [
                'run_id' => $runId,
            ]);
            return response()->json(['message' => 'Run not found, callback ignored.'], 200);
        }

        $internalStatus = $this->stateService->normalizeStatus($validated['status']);

        if ($internalStatus === null) {
            return response()->json(['message' => 'Unrecognised status, ignored.'], 200);
        }

        $this->stateService->transition($run, $internalStatus, [
            'baseline_metrics' => $validated['baseline_metrics'] ?? null,
            'candidate_metrics' => $validated['candidate_metrics'] ?? null,
            'baseline_weights_sha256' => $validated['baseline_hash'] ?? null,
            'candidate_weights_path' => $validated['candidate_weights_path'] ?? null,
            'error_message' => $validated['error_message'] ?? null,
            'step' => $validated['step'] ?? null,
            'progress' => PcdRetrainRunStateService::progressFrom($validated),
        ]);

        return response()->json(['message' => 'OK'], 200);
    }
}
