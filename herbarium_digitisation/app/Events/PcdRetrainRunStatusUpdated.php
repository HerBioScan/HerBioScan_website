<?php

namespace App\Events;

use App\Models\PcdRetrainRun;
use Illuminate\Broadcasting\InteractsWithSockets;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

class PcdRetrainRunStatusUpdated implements ShouldBroadcastNow
{
    use Dispatchable, InteractsWithSockets, SerializesModels;

    public function __construct(
        private readonly int $userId,
        public readonly PcdRetrainRun $run,
    ) {
    }

    /**
     * Scoped to the run's initiator only, matching the
     * wfo-import.admin.{userId} precedent — other admins see runs on next
     * page load/poll, not a push.
     */
    public function broadcastOn(): array
    {
        return [new PrivateChannel("pcd-retrain.admin.{$this->userId}")];
    }

    public function broadcastAs(): string
    {
        return 'PcdRetrainRunStatusUpdated';
    }

    public function broadcastWith(): array
    {
        return [
            'run_id' => $this->run->external_run_id,
            'status' => $this->run->status,
            'step' => $this->run->step,
            'progress' => $this->run->progress,
            'baseline_metrics' => $this->run->baseline_metrics,
            'candidate_metrics' => $this->run->candidate_metrics,
            'error_message' => $this->run->error_message,
        ];
    }
}
