<?php

namespace App\Notifications;

use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

class AccountRequestDeclined extends Notification
{
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        return (new MailMessage)
            ->subject('Your HerBioScan account request')
            ->greeting('Hello,')
            ->line('Unfortunately, your request for a HerBioScan account was not approved.')
            ->line('If you believe this is a mistake, please contact the administrator or submit a new request.');
    }
}
