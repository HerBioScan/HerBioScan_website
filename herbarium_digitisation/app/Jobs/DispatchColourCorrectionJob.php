<?php

namespace App\Jobs;

use App\Models\ExtractJob;
use App\Services\ColourCorrectionService;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

/**
 * Deliberately standalone: only depends on ExtractJob/ExtractJobImage and the
 * ColourCorrectionService HTTP client. It selects images via
 * ExtractJobImage::effectivelyAccepted() -- the same "included in this job"
 * flag HerbascanService already uses -- rather than anything IQC-specific, so
 * it can be dispatched from anywhere images are considered ready (today,
 * after IQC accepts them; later, directly from ingestion if IQC is removed).
 */
class DispatchColourCorrectionJob implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    public int $backoff = 30;

    public function __construct(
        private readonly int $jobId,
    ) {
    }

    public function handle(ColourCorrectionService $cc): void
    {
        $this->console("Starting dispatch for internal job_id={$this->jobId}");

        $job = ExtractJob::with('images')->find($this->jobId);

        if (!$job) {
            $this->console("Job not found. Skipping dispatch.");
            return;
        }

        $images = $job->images
            ->filter(fn($image) => $image->effectivelyAccepted())
            ->map(fn($image) => [
                'stored_path' => $image->stored_path,
                'original_filename' => $image->original_filename,
            ])
            ->values()
            ->all();

        if ($images === []) {
            $this->console("No accepted images to colour-correct for external_job_id={$job->external_job_id}. Marking skipped.");
            $job->update([
                'cc_status' => 'skipped',
            ]);
            return;
        }

        $job->update([
            'cc_status' => 'dispatching',
            'cc_started_at' => $job->cc_started_at ?? now(),
        ]);

        $this->console("Dispatching " . count($images) . " image(s) to CC for external_job_id={$job->external_job_id}");

        $response = $cc->submitStoredImages($job->external_job_id, $images);

        $status = $response['status'] ?? 'unknown';
        $queued = $response['queued_images'] ?? count($images);
        $this->console("CC accepted request: status={$status}, queued_images={$queued}, external_job_id={$job->external_job_id}");

        $job->update([
            'cc_status' => 'running',
        ]);
    }

    public function failed(?\Throwable $exception): void
    {
        $job = ExtractJob::find($this->jobId);

        if (!$job) {
            return;
        }

        $message = $exception?->getMessage() ?? 'Colour correction dispatch failed after retries.';

        $this->console("Dispatch failed for internal job_id={$this->jobId}: {$message}");

        // Non-blocking: CC is an enrichment step, so its failure does not
        // fail the wider digitisation job the way an IQC dispatch failure does.
        $job->update([
            'cc_status' => 'failed',
            'cc_failed_at' => now(),
        ]);
    }

    private function console(string $message): void
    {
        if (defined('STDOUT')) {
            fwrite(STDOUT, '[CC Queue] ' . $message . PHP_EOL);
        }
    }
}
