<?php

namespace App\Jobs;

use App\Models\ExtractJob;
use App\Services\DigitisationOutputArtifactService;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Log;

/**
 * Downloads and stores each segmented-image artifact HerbaScan reported in a
 * completion callback. Moved off the callback request itself because looping
 * over 50+ images synchronously routinely exceeded PHP's max_execution_time,
 * fataling the request mid-loop and causing HerbaScan to retry the same slow
 * callback repeatedly.
 */
class PersistSegmentedArtifactsJob implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    public int $backoff = 30;

    /**
     * @param  array<int, array<string, mixed>>  $artifacts
     */
    public function __construct(
        private readonly int $jobId,
        private readonly array $artifacts,
    ) {
    }

    public function handle(DigitisationOutputArtifactService $artifactService): void
    {
        $job = ExtractJob::find($this->jobId);

        if (!$job) {
            return;
        }

        $summary = $artifactService->persistSegmentedImagesFromCallback($job, $this->artifacts);

        Log::info('PersistSegmentedArtifactsJob: segmented artifacts persisted', [
            'job_id' => $job->external_job_id,
            'stored' => $summary['stored'],
            'failed' => $summary['failed'],
            'skipped' => $summary['skipped'],
        ]);
    }

    public function failed(?\Throwable $exception): void
    {
        $job = ExtractJob::find($this->jobId);

        Log::error('PersistSegmentedArtifactsJob: failed after retries', [
            'job_id' => $job?->external_job_id ?? $this->jobId,
            'error' => $exception?->getMessage(),
        ]);
    }
}
