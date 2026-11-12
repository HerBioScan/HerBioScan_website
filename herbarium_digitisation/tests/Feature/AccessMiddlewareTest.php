<?php

use App\Http\Middleware\SetLocale;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\App;

// Gaps left by RbacMatrixTest (which already covers pending, admin-vs-botanist and unknown roles).

it('logs out an account deactivated while signed in and sends it to login', function () {
    $user = User::factory()->create(['status' => 'inactive']);

    $this->actingAs($user)->get('/')
        ->assertRedirect(route('login'))
        ->assertSessionHasErrors('email');

    $this->assertGuest();
});

it('stops a deactivated account on JSON routes too, not just pages', function () {
    $user = User::factory()->create(['status' => 'inactive']);

    $this->actingAs($user)->getJson('/api/digitisation/jobs')->assertRedirect(route('login'));
    $this->assertGuest();
});

// EnsureUserIsAdmin redirects non-admins to the dashboard (it does not 403).
it('sends botanists home from every admin route', function (string $method, string $url) {
    foreach (['junior_botanist', 'senior_botanist'] as $role) {
        $this->actingAs(User::factory()->create(['role' => $role]))
            ->call($method, $url)
            ->assertRedirect(route('dashboard'));
    }
})->with([
    ['GET', '/admin/admin_dashboard'],
    ['GET', '/admin/users/create'],
    ['POST', '/admin/users'],
    ['GET', '/admin/pipeline-settings'],
    ['POST', '/admin/pipeline-settings'],
    ['GET', '/admin/wfo-import'],
    ['POST', '/admin/wfo-import'],
]);

it('answers a botanist route with 403 JSON, not a redirect, for an admin API call', function () {
    $this->actingAs(User::factory()->create(['role' => 'admin']))
        ->getJson('/api/digitisation/jobs')
        ->assertForbidden();
});

function localeAfter(Request $request): string
{
    app(SetLocale::class)->handle($request, fn () => response('ok'));

    return App::getLocale();
}

it('uses the signed-in user\'s saved language over the cookie', function () {
    $request = Request::create('/', 'GET', [], ['locale' => 'ms']);
    $request->setUserResolver(fn () => User::factory()->make(['locale' => 'zh']));

    expect(localeAfter($request))->toBe('zh');
});

it('falls back to the locale cookie for guests', function () {
    expect(localeAfter(Request::create('/', 'GET', [], ['locale' => 'ms'])))->toBe('ms');
});

it('ignores an unsupported language and uses the app default', function () {
    $request = Request::create('/', 'GET', [], ['locale' => 'fr']);

    expect(localeAfter($request))->toBe(config('app.locale'));
});
