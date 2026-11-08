<?php

namespace App\Events;

use Illuminate\Broadcasting\InteractsWithSockets;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;
use Illuminate\Foundation\Events\Dispatchable;

class MobileScanStatusUpdated implements ShouldBroadcastNow
{
    use Dispatchable, InteractsWithSockets;

    public function __construct(
        public readonly int $userId,
        public readonly string $status,
        public readonly int $photoCount,
        public readonly ?string $thumbnail,
    ) {
    }

    /**
     * Broadcast on the desktop user's own private channel so only the person
     * who minted the scan link sees their phone's live status.
     */
    public function broadcastOn(): array
    {
        return [
            new PrivateChannel("mobile-scan.user.{$this->userId}"),
        ];
    }

    public function broadcastWith(): array
    {
        return [
            'status'      => $this->status,
            'photo_count' => $this->photoCount,
            'thumbnail'   => $this->thumbnail,
        ];
    }
}
