<?php

namespace App\Events;

use Illuminate\Broadcasting\InteractsWithSockets;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

class IdentificationStatusUpdated implements ShouldBroadcastNow
{
    use Dispatchable, InteractsWithSockets, SerializesModels;

    public function __construct(
        private readonly int $userId,
        private readonly int $requestId,
        private readonly string $status,
    ) {}

    public function broadcastOn(): array
    {
        return [new PrivateChannel("identification.user.{$this->userId}")];
    }

    public function broadcastAs(): string
    {
        return 'IdentificationStatusUpdated';
    }

    public function broadcastWith(): array
    {
        return [
            'request_id' => $this->requestId,
            'status'     => $this->status,
        ];
    }
}
