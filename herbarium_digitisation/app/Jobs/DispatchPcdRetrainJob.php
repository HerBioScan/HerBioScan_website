<?php

namespace App\Jobs;

use App\Models\PcdRetrainRun;
use App\Services\PcdDatasetExportService;
use App\Services\PcdRetrainRunStateService;
use App\Services\PcdRetrainService;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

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

        if (!$run) {
            return;
        }

        ['path' => $zipPath, 'summary' => $summary] = $exportService->buildZip();
        $run->update(['dataset_export_summary' => $summary]);

        $retrainService->trigger($run->external_run_id, $zipPath, epochs: 100);

        @unlink($zipPath);

        $stateService->transition($run, 'accepted');
    }

    public function failed(?\Throwable $exception): void
    {
        $run = PcdRetrainRun::find($this->runId);

        if (!$run) {
            return;
        }

        $run->update([
            'status' => 'failed',
            'error_message' => 'Retrain dispatch failed: '.($exception?->getMessage() ?? 'unknown error'),
            'failed_at' => now(),
        ]);
    }
}
