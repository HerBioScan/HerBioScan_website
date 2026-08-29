<?php

namespace App\Events;

use Illuminate\Broadcasting\InteractsWithSockets;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

class WfoImportStatusUpdated implements ShouldBroadcastNow
{
    use Dispatchable, InteractsWithSockets, SerializesModels;

    public function __construct(
        private readonly int $userId,
        private readonly int $runId,
        private readonly string $status,
        private readonly ?string $errorMessage = null,
        private readonly ?int $nameCount = null,
        private readonly ?int $taxonCount = null,
        private readonly ?int $synonymCount = null,
    ) {}

    public function broadcastOn(): array
    {
        return [new PrivateChannel("wfo-import.admin.{$this->userId}")];
    }

    public function broadcastAs(): string
    {
        return 'WfoImportStatusUpdated';
    }

    public function broadcastWith(): array
    {
        return [
            'run_id' => $this->runId,
            'status' => $this->status,
            'error_message' => $this->errorMessage,
            'name_count' => $this->nameCount,
            'taxon_count' => $this->taxonCount,
            'synonym_count' => $this->synonymCount,
        ];
    }
}
