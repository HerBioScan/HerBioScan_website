<?php

namespace App\Notifications;

use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

class AccountApproved extends Notification
{
    public function __construct(
        public readonly string $token,
    ) {}

    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $url = url(route('password.reset', [
            'token' => $this->token,
            'email' => $notifiable->getEmailForPasswordReset(),
            'mode'  => 'create',
        ], false));

        return (new MailMessage)
            ->subject('Your HerBioScan account request was approved')
            ->greeting('Welcome to HerBioScan!')
            ->line('An administrator has approved your account request.')
            ->line('Click the button below to set your password and get started.')
            ->action('Set your password', $url)
            ->line('This link will expire in 60 minutes. If it expires, use "Forgot password" on the login page.');
    }
}
