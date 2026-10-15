<?php

namespace Database\Seeders;

use App\Models\PcdRetrainRun;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

/**
 * Extra fixtures for the Playwright suite only (tests/e2e). Run after DatabaseSeeder by the
 * e2e webServer command in playwright.config.ts; not part of DatabaseSeeder so dev data stays clean.
 * All accounts use password "1234" so specs can log in as them.
 */
class E2eSeeder extends Seeder
{
    public function run(): void
    {
        $accounts = [
            'inactive@example.com' => 'inactive',
            'pending-login@example.com' => 'pending', // never approved: login must be refused
            'pending-approve@example.com' => 'pending',
            'pending-decline@example.com' => 'pending',
            'twofa@example.com' => 'active', // enables 2FA during the auth spec
            'settings@example.com' => 'active', // profile/password/locale changes (browse/profile-settings spec)
        ];

        foreach ($accounts as $email => $status) {
            User::firstOrCreate(
                ['email' => $email],
                [
                    'name' => explode('@', $email)[0],
                    'password' => Hash::make('1234'),
                    'role' => 'fds_staff',
                    'status' => $status,
                ],
            );
        }

        // Finished PCD retrain runs, so the admin page has rows to render and wrong-state
        // guards to hit without Herbascan. Never seed pending/running: that would block Start.
        PcdRetrainRun::firstOrCreate(
            ['external_run_id' => 'e2e-run-failed'],
            ['status' => 'failed', 'epochs' => 5, 'error_message' => 'e2e seeded failure', 'failed_at' => now()],
        );
        PcdRetrainRun::firstOrCreate(
            ['external_run_id' => 'e2e-run-completed'],
            ['status' => 'completed', 'epochs' => 5, 'baseline_weights_sha256' => str_repeat('a', 64), 'completed_at' => now()],
        );
    }
}
