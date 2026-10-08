<?php

namespace App\Services;

use App\Jobs\DispatchPcdRetrainJob;
use App\Models\PcdImage;
use App\Models\PcdRetrainRun;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * HTTP client to Herbascan's PCD retraining endpoints. Reuses
 * config('services.herbascan.url')/.api_key verbatim — both already exist
 * and are already used by PcdInferenceService — no new env vars needed here.
 */
class PcdRetrainService
{
    private string $baseUrl;

    public function __construct()
    {
        $this->baseUrl = rtrim((string) config('services.herbascan.url'), '/');
    }

    /**
     * Create a pending retrain run and dispatch it — shared by the
     * admin-triggered "Start Retrain" button and the scheduled threshold
     * check (PcdCheckRetrainThreshold).
     *
     * @throws RuntimeException when a run is already in progress
     */
    public function startRun(?int $triggeredBy): PcdRetrainRun
    {
        if (PcdRetrainRun::whereNotIn('status', ['failed', 'promoted', 'discarded'])->exists()) {
            throw new RuntimeException('A retrain run is already in progress. Wait for it to finish before starting another.');
        }

        $run = PcdRetrainRun::create([
            'external_run_id' => (string) Str::uuid(),
            'status' => 'pending',
            'triggered_by' => $triggeredBy,
            'dataset_image_count_at_trigger' => PcdImage::whereNotNull('verified_at')->count(),
        ]);

        DispatchPcdRetrainJob::dispatch($run->id);

        return $run;
    }

    /**
     * Upload the exported dataset zip and start a retrain run.
     *
     * @throws RuntimeException when the microservice returns a non-2xx status
     */
    public function trigger(string $runId, string $zipPath, int $epochs): array
    {
        if (!file_exists($zipPath)) {
            throw new RuntimeException("Dataset zip not found: {$zipPath}");
        }

        $response = Http::timeout(1800)
            ->withHeaders(['Authorization' => 'Bearer '.config('services.herbascan.api_key')])
            ->asMultipart()
            ->attach('dataset', fopen($zipPath, 'rb'), basename($zipPath))
            ->post("{$this->baseUrl}/api/v1/pcd/retrain/upload", [
                'run_id' => $runId,
                'epochs' => $epochs,
            ]);

        if (!$response->successful()) {
            throw new RuntimeException(
                "PCD retrain trigger failed [{$response->status()}]: {$response->body()}"
            );
        }

        return $response->json() ?? [];
    }

    /**
     * Read back a run's status/report — the recovery path for a lost final
     * callback.
     *
     * @throws RuntimeException when the microservice returns a non-2xx status
     */
    public function status(string $runId): array
    {
        $response = Http::timeout(30)
            ->withHeaders(['Authorization' => 'Bearer '.config('services.herbascan.api_key')])
            ->get("{$this->baseUrl}/api/v1/pcd/retrain/{$runId}");

        if (!$response->successful()) {
            throw new RuntimeException(
                "PCD retrain status fetch failed [{$response->status()}]: {$response->body()}"
            );
        }

        return $response->json() ?? [];
    }

    /**
     * Promote a completed run's candidate weights to weights/pcd/best.*.
     *
     * @throws RuntimeException when the microservice returns a non-2xx status
     *                          (404 missing candidate, 409 stale baseline hash,
     *                          422 smoke-test failure, 500 partial-swap failure)
     */
    public function promote(string $runId, string $baselineSha256): array
    {
        $response = Http::timeout(60)
            ->withHeaders(['Authorization' => 'Bearer '.config('services.herbascan.api_key')])
            ->post("{$this->baseUrl}/api/v1/pcd/retrain/{$runId}/promote", [
                'baseline_sha256' => $baselineSha256,
            ]);

        if (!$response->successful()) {
            throw new RuntimeException(
                "PCD retrain promote failed [{$response->status()}]: {$response->body()}"
            );
        }

        return $response->json() ?? [];
    }

    /**
     * Delete a run's candidate weight files and training artifacts.
     * Best-effort — callers should catch and log rather than fail the
     * discard on an error here.
     *
     * @throws RuntimeException when the microservice returns a non-2xx status
     */
    public function discard(string $runId): array
    {
        $response = Http::timeout(60)
            ->withHeaders(['Authorization' => 'Bearer '.config('services.herbascan.api_key')])
            ->delete("{$this->baseUrl}/api/v1/pcd/retrain/{$runId}");

        if (!$response->successful()) {
            throw new RuntimeException(
                "PCD retrain discard failed [{$response->status()}]: {$response->body()}"
            );
        }

        return $response->json() ?? [];
    }
}
