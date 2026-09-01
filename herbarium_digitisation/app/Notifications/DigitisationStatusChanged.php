<?php

namespace App\Notifications;

use Illuminate\Notifications\Notification;

class DigitisationStatusChanged extends Notification
{
    public function __construct(
        public readonly string $jobId,
        public readonly ?string $jobName,
        public readonly string $status,
        public readonly ?string $errorMessage,
    ) {}

    public function via(object $notifiable): array
    {
        return ['database'];
    }

    public function toDatabase(object $notifiable): array
    {
        return [
            'job_id'        => $this->jobId,
            'job_name'      => $this->jobName,
            'status'        => $this->status,
            'error_message' => $this->errorMessage,
        ];
    }
}
