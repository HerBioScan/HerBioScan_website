<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Only does anything while CACHE_STORE=database - harmless no-op otherwise.
// The `scheduler` container already runs `php artisan schedule:work`
// continuously, so this starts firing with no extra deployment step.
Schedule::command('cache:prune-expired')->daily();
