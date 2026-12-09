<?php

namespace App\Notifications;

use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

class NewAccountInvitation extends Notification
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
            ->subject('Your HerBioScan account has been created')
            ->greeting('Welcome to HerBioScan!')
            ->line('An administrator has created an account for you.')
            ->line('Click the button below to set your password and get started.')
            ->action('Set your password', $url)
            ->line('This link will expire in 60 minutes.')
            ->line('If you were not expecting this account, no further action is required.');
    }
}
