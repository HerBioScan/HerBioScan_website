<?php

namespace App\Notifications;

use Illuminate\Notifications\Notification;

class IdentificationStatusChanged extends Notification
{
    public function __construct(
        public readonly int $requestId,
        public readonly string $status,
        public readonly ?string $species,
        public readonly ?string $imagePath,
        public readonly ?string $errorMessage,
        public readonly int $attempt = 1,
        public readonly int $maxAttempts = 3,
    ) {}

    public function via(object $notifiable): array
    {
        return ['database'];
    }

    public function toDatabase(object $notifiable): array
    {
        return [
            'request_id'    => $this->requestId,
            'status'        => $this->status,
            'species'       => $this->species,
            'image_path'    => $this->imagePath,
            'error_message' => $this->errorMessage,
            'attempt'       => $this->attempt,
            'max_attempts'  => $this->maxAttempts,
        ];
    }
}
