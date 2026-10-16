<?php

namespace App\Jobs;

use App\Models\ExtractJob;
use App\Services\ComponentIngestService;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use RuntimeException;

/**
 * Downloads and stores a finished job's Data/Components documents. Queued (not run
 * inside the HerbaScan callback) so N downloads cannot outlast the callback's
 * timeout and trigger a retried callback. Safe to retry: ingest is idempotent per sheet.
 */
class IngestSegmentationComponentsJob implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    public int $backoff = 30;

    /**
     * @param  string[]  $componentFiles  result_files entries already filtered to Data/Components/*.json
     */
    public function __construct(
        private readonly int $jobId,
        private readonly array $componentFiles,
    ) {}

    public function handle(ComponentIngestService $ingest): void
    {
        $job = ExtractJob::find($this->jobId);

        if (! $job) {
            return;
        }

        $summary = $ingest->ingest($job, $this->componentFiles);

        if ($summary['failed'] > 0) {
            // Sheets already imported are skipped on the retry; only the failed ones are redone.
            throw new RuntimeException("Component ingest failed for {$summary['failed']} file(s) of job {$job->external_job_id}.");
        }
    }
}
