<?php

namespace App\Jobs;

use App\Models\PcdRetrainRun;
use App\Services\PcdDatasetExportService;
use App\Services\PcdRetrainRunStateService;
use App\Services\PcdRetrainService;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Log;

class DispatchPcdRetrainJob implements ShouldQueue
{
    use Queueable;

    // Deliberately 1, not IQC's 3: if the upload times out *after* Herbascan
    // already accepted and started training, a retry would re-upload the
    // whole dataset and hit Herbascan's own .active_run lock as a 409 —
    // better to fail once, cleanly, than burn two more wasted attempts with
    // no safe automatic-retry semantics for "did the remote side actually
    // start or not".
    public int $tries = 1;

    // Ceiling on this job's own work (zip build + upload), not on the
    // remote training run itself — Herbascan trains asynchronously after
    // returning 202, same shape as the existing jobs/upload flow.
    public int $timeout = 1800;

    // Rides the default queue rather than a named one — see
    // PcdRetrainRunStateService/the retraining plan for why: no
    // supervisor/worker config was found confirming named queues (iqc, cc,
    // identification) are actually drained in this deployment.

    public function __construct(private readonly int $runId)
    {
    }

    public function handle(
        PcdDatasetExportService $exportService,
        PcdRetrainService $retrainService,
        PcdRetrainRunStateService $stateService,
    ): void {
        $run = PcdRetrainRun::find($this->runId);

        // Cancelled (or otherwise moved on) while this job sat in the queue.
        if (!$run || $run->status !== 'pending') {
            return;
        }

        ['path' => $zipPath, 'summary' => $summary, 'images' => $images] = $exportService->buildZip();
        $run->update(['dataset_export_summary' => $summary, 'dataset_image_ids' => $images]);

        $known = null;
        try {
            $retrainService->trigger($run->external_run_id, $zipPath, epochs: $run->epochs);
        } catch (ConnectionException $e) {
            // Timed out / dropped mid-upload: Herbascan may still have accepted
            // and started the run. Ask it; if it has no record (or can't be
            // reached), the original failure stands.
            try {
                $known = $retrainService->status($run->external_run_id);
            } catch (\Throwable) {
                throw $e;
            }
        } finally {
            @unlink($zipPath);
        }

        // Cancelled during the upload: Herbascan has already accepted it, so
        // stop that training instead of leaving an orphan holding the GPU.
        if ($run->fresh()->isTerminal()) {
            try {
                $retrainService->cancel($run->external_run_id);
            } catch (\Throwable $e) {
                Log::warning('DispatchPcdRetrainJob: could not cancel run cancelled mid-upload', [
                    'run_id' => $run->external_run_id,
                    'error' => $e->getMessage(),
                ]);
            }
            return;
        }

        $known
            ? $stateService->syncFromRemote($run, $known)
            : $stateService->transition($run, 'accepted');
    }

    public function failed(?\Throwable $exception): void
    {
        $run = PcdRetrainRun::find($this->runId);

        if (!$run || $run->isTerminal()) {
            return;
        }

        $run->update([
            'status' => 'failed',
            'error_message' => 'Retrain dispatch failed: '.($exception?->getMessage() ?? 'unknown error'),
            'failed_at' => now(),
        ]);
    }
}
