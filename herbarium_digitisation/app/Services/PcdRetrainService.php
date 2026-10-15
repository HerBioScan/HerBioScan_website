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

    public function __construct(private readonly PcdBaseDatasetService $baseDataset)
    {
        $this->baseUrl = rtrim((string) config('services.herbascan.url'), '/');
    }

    /**
     * Verified-image count per split (zero-filled). Herbascan refuses to
     * train unless every split has at least one.
     *
     * @return array{train: int, val: int, test: int}
     */
    public function verifiedSplitCounts(): array
    {
        $counts = PcdImage::whereNotNull('verified_at')
            ->selectRaw('split, count(*) as c')
            ->groupBy('split')
            ->pluck('c', 'split');

        return [
            'train' => (int) ($counts['train'] ?? 0),
            'val' => (int) ($counts['val'] ?? 0),
            'test' => (int) ($counts['test'] ?? 0),
        ];
    }

    /**
     * Images a run would actually train on per split: verified review images
     * plus the uploaded base dataset. This is what split-readiness checks use.
     *
     * @return array{train: int, val: int, test: int}
     */
    public function datasetSplitCounts(): array
    {
        $base = $this->baseDataset->counts();
        $counts = $this->verifiedSplitCounts();

        foreach ($counts as $split => $n) {
            $counts[$split] = $n + $base[$split];
        }

        return $counts;
    }

    /**
     * Create a pending retrain run and dispatch it — shared by the
     * admin-triggered "Start Retrain" button and the scheduled threshold
     * check (PcdCheckRetrainThreshold).
     *
     * @throws RuntimeException when a run is already in progress, or a split has no verified images
     */
    public function startRun(?int $triggeredBy, int $epochs = 100): PcdRetrainRun
    {
        if (PcdRetrainRun::whereNotIn('status', ['failed', 'promoted', 'discarded'])->exists()) {
            throw new RuntimeException('A retrain run is already in progress. Wait for it to finish before starting another.');
        }

        $missing = array_keys(array_filter($this->datasetSplitCounts(), fn (int $n) => $n === 0));
        if ($missing !== []) {
            throw new RuntimeException('Verify at least one annotated image (or upload a base dataset) for every split first — missing: '.implode(', ', $missing).'.');
        }

        $run = PcdRetrainRun::create([
            'external_run_id' => (string) Str::uuid(),
            'status' => 'pending',
            'epochs' => $epochs,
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
                "PCD retrain status fetch failed [{$response->status()}]: {$response->body()}",
                $response->status(), // callers distinguish 404 (Herbascan has no such run) from other failures
            );
        }

        return $response->json() ?? [];
    }

    /**
     * Abort an in-progress run (kills its eval/training subprocess).
     *
     * @throws RuntimeException when the microservice returns a non-2xx status
     *                          (404 unknown run, 409 not in progress); the
     *                          HTTP status is the exception code
     */
    public function cancel(string $runId): array
    {
        $response = Http::timeout(30)
            ->withHeaders(['Authorization' => 'Bearer '.config('services.herbascan.api_key')])
            ->post("{$this->baseUrl}/api/v1/pcd/retrain/{$runId}/cancel");

        if (!$response->successful()) {
            throw new RuntimeException(
                "PCD retrain cancel failed [{$response->status()}]: {$response->body()}",
                $response->status(),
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
