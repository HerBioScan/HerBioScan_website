<?php

use App\Models\User;
use Illuminate\Support\Facades\Route;

// The system is for existing users only. A route may be open to a guest only if it has to be: signing in
// and out, requesting an account, the signed phone-scan link, and the microservice callbacks (bearer token).
// A new route outside `auth` fails this test, which is the point.

const OPEN_ROUTES = [
    'login', 'register', 'forgot-password', 'reset-password', 'reset-password/{token}',
    'two-factor-challenge', 'logout',
    'scan', 'scan/status',                 // signed URL minted for a logged-in user
    'broadcasting/auth',                   // Laravel checks the session itself and answers 403
    'storage/{path}', 'up',                // framework: local-disk files (signed) and the health check
];

it('keeps every route behind auth except the ones that must be open', function () {
    $open = collect(Route::getRoutes()->getRoutes())
        ->reject(fn ($route) => collect($route->gatherMiddleware())->contains(
            fn ($middleware) => is_string($middleware) && (str_starts_with($middleware, 'auth') || str_contains($middleware, 'Authenticate')),
        ))
        ->reject(fn ($route) => str_starts_with($route->uri(), 'api/internal/')) // bearer-token callbacks
        ->reject(fn ($route) => str_starts_with($route->uri(), '_'))              // dev tooling (_boost, _ignition)
        ->reject(fn ($route) => in_array($route->uri(), OPEN_ROUTES, true))
        ->map(fn ($route) => implode('|', $route->methods()).' '.$route->uri())
        ->values()
        ->all();

    expect($open)->toBe([]);
});

it('keeps the callbacks on a bearer token', function () {
    $callbacks = collect(Route::getRoutes()->getRoutes())
        ->filter(fn ($route) => str_starts_with($route->uri(), 'api/internal/'));

    expect($callbacks)->not->toBeEmpty();
    foreach ($callbacks as $route) {
        expect(collect($route->gatherMiddleware())->contains(fn ($m) => is_string($m) && str_contains($m, 'Verify')))
            ->toBeTrue("{$route->uri()} has no token middleware");
    }
});

it('turns guests away from the data and lookup endpoints', function (string $url) {
    $this->getJson($url)->assertUnauthorized();
})->with([
    '/herbarium-sheets', '/plant-details?sheet_id=1', '/home-data', '/stats-data', '/stats-records',
    '/api/herbarium-sheets/1/original-preview', '/api/species-distribution', '/api/species-distribution/1',
    '/api/environmental-conditions', '/api/species-labels', '/api/species-check', '/api/geoname-lookup',
]);

it('redirects a guest from the identification result page to the login', function () {
    $this->get('/identification/1')->assertRedirect('/login');
});

it('still serves a signed-in user the lookups that moved into the auth group', function () {
    $this->actingAs(User::factory()->create())
        ->getJson('/api/species-labels')
        ->assertOk();
});
