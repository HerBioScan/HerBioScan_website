<?php

namespace App\Jobs;

use App\Models\ExtractJob;
use App\Services\HerbascanService;
use App\Services\SegmentationResegmentService;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Log;

/**
 * Uploads a re-segment request's sheets and staged boxes to Herbascan. Queued because it streams the
 * original images (several MB each) and must not hold the reviewer's request open. Not retried: a
 * failure goes back to the reviewer on the sheet, who presses Re-segment again.
 */
class SubmitResegmentJob implements ShouldQueue
{
    use Queueable;

    public int $tries = 1;

    public function __construct(
        private readonly int $jobId,
        private readonly string $requestId,
    ) {}

    public function handle(HerbascanService $herbascan, SegmentationResegmentService $resegment): void
    {
        $job = ExtractJob::find($this->jobId);
        if (! $job) {
            return;
        }

        $images = $job->images()
            ->where('resegment_request_id', $this->requestId)
            ->where('review_status', 'resegmenting')
            ->get();

        if ($images->isEmpty()) {
            return; // superseded or already finished
        }

        $boxesByFile = [];
        foreach ($images as $image) {
            $boxesByFile[$image->original_filename] = array_map(
                static fn (array $box) => [
                    'class_id' => $box['class_id'],
                    'x1' => $box['bbox'][0], 'y1' => $box['bbox'][1],
                    'x2' => $box['bbox'][2], 'y2' => $box['bbox'][3],
                ],
                $image->pending_boxes ?? [],
            );
        }

        try {
            $herbascan->resegment(
                $job->external_job_id,
                $this->requestId,
                // Boxes are in the analysed frame, so send the upright copy when the sheet has one.
                $images->map(fn ($image) => [
                    'stored_path' => $image->stored_path,
                    'file_path' => $image->analysedPath(),
                    'original_filename' => $image->original_filename,
                ])->all(),
                $boxesByFile,
            );
        } catch (\Throwable $e) {
            Log::warning('SubmitResegmentJob: HerbaScan refused the request', [
                'job_id' => $job->external_job_id,
                'request_id' => $this->requestId,
                'error' => $e->getMessage(),
            ]);

            $resegment->fail($job, $this->requestId, 'HerbaScan could not start the re-segmentation: '.$e->getMessage());
        }
    }
}
