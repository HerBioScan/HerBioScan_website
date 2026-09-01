<?php

namespace App\Events;

use Illuminate\Broadcasting\InteractsWithSockets;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

class NotificationUpdated implements ShouldBroadcastNow
{
    use Dispatchable, InteractsWithSockets, SerializesModels;

    public function __construct(
        private readonly int $userId,
        private readonly array $notifications,
        private readonly int $unreadCount,
    ) {}

    public function broadcastOn(): array
    {
        return [new PrivateChannel("notifications.user.{$this->userId}")];
    }

    public function broadcastAs(): string
    {
        return 'NotificationUpdated';
    }

    public function broadcastWith(): array
    {
        return [
            'notifications' => $this->notifications,
            'unread_count'  => $this->unreadCount,
        ];
    }
}
