<?php

use App\Models\User;
use Illuminate\Support\Facades\Route;

// These routes used to sit outside every auth group, so a guest could list, view, upload, delete and
// re-run jobs. Keep them behind `auth`.

it('has no digitisation route outside the auth middleware', function () {
    $open = collect(Route::getRoutes()->getRoutes())
        ->filter(fn ($route) => str_contains($route->uri(), 'digitisation'))
        // HerbaScan/IQC/OCR callbacks use bearer-token middleware instead of a session
        ->reject(fn ($route) => str_contains($route->uri(), 'internal/'))
        ->reject(fn ($route) => in_array('auth', $route->gatherMiddleware(), true))
        ->map(fn ($route) => implode('|', $route->methods()).' '.$route->uri())
        ->values()
        ->all();

    expect($open)->toBe([]);
});

it('turns guests away from the digitisation API and upload', function () {
    $this->getJson('/api/digitisation/jobs')->assertUnauthorized();
    $this->getJson('/api/digitisation/jobs/some-job/outputs')->assertUnauthorized();
    $this->getJson('/api/digitisation/jobs/some-job/images/1/preview')->assertUnauthorized();
    $this->deleteJson('/api/digitisation/jobs/some-job')->assertUnauthorized();
    $this->postJson('/api/digitisation/jobs/some-job/submit')->assertUnauthorized();
    $this->postJson('/digitisation')->assertUnauthorized();

    $this->get('/digitisation')->assertRedirect('/login');
});

it('still lets a signed-in user reach the digitisation API', function () {
    $this->actingAs(User::factory()->create())
        ->getJson('/api/digitisation/jobs')
        ->assertOk();
});
