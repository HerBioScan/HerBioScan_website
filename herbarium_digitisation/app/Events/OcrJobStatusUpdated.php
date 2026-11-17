<?php

namespace App\Events;

use App\Models\ExtractJob;
use Illuminate\Broadcasting\InteractsWithSockets;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

/**
 * Lets the OCR-results page (digitisation1.tsx) learn about OCR's own
 * start/completion the moment OcrJobStateService::applyCallback() records
 * it, instead of waiting on its next poll tick. Mirrors
 * IdentificationStatusUpdated - ShouldBroadcastNow because this fires from
 * inside an HTTP webhook handler and the point is to notify the browser
 * right now, not whenever a queue worker gets to it.
 */
class OcrJobStatusUpdated implements ShouldBroadcastNow
{
    use Dispatchable, InteractsWithSockets, SerializesModels;

    public function __construct(public readonly ExtractJob $job)
    {
    }

    /**
     * Same already-authorized channel job.tsx uses for
     * DigitisationJobStatusUpdated (routes/channels.php) - no new channel
     * needed.
     */
    public function broadcastOn(): array
    {
        return [
            new PrivateChannel("digitisation.user.{$this->job->user_id}"),
        ];
    }

    public function broadcastAs(): string
    {
        return 'OcrJobStatusUpdated';
    }

    public function broadcastWith(): array
    {
        return [
            'job_id' => $this->job->external_job_id,
            'ocr_status' => $this->job->ocr_status,
            'ocr_started_at' => $this->job->ocr_started_at?->toIso8601String(),
            'ocr_completed_at' => $this->job->ocr_completed_at?->toIso8601String(),
            'ocr_failed_at' => $this->job->ocr_failed_at?->toIso8601String(),
            'ocr_error_message' => $this->job->ocr_error_message,
        ];
    }
}
