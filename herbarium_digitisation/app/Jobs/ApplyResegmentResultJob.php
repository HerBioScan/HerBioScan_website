<?php

namespace App\Jobs;

use App\Models\ExtractJob;
use App\Services\SegmentationResegmentService;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

/**
 * Merges a finished re-segmentation into the sheets that asked for it. Queued, like the first ingest,
 * so the result downloads cannot outlast Herbascan's callback timeout. A retry only redoes the
 * sheets that were not merged yet.
 */
class ApplyResegmentResultJob implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    public int $backoff = 30;

    /**
     * @param  string[]  $componentFiles  result_files entries already filtered to Data/Components/*.json
     */
    public function __construct(
        private readonly int $jobId,
        private readonly string $requestId,
        private readonly bool $succeeded,
        private readonly array $componentFiles,
        private readonly ?string $error,
    ) {}

    public function handle(SegmentationResegmentService $resegment): void
    {
        $job = ExtractJob::find($this->jobId);

        if ($job) {
            $resegment->apply($job, $this->requestId, $this->succeeded, $this->componentFiles, $this->error);
        }
    }

    /** All tries used (the result could not be downloaded): free the sheets that never merged. */
    public function failed(?\Throwable $exception): void
    {
        $job = ExtractJob::find($this->jobId);

        if ($job) {
            app(SegmentationResegmentService::class)->fail($job, $this->requestId, 'The result could not be fetched from HerbaScan. Try again.');
        }
    }
}
