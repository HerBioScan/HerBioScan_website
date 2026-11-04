<?php

use App\Models\AnnotationBatch;
use App\Models\AuditLog;
use App\Models\User;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;

// HerbaScan RBAC matrix: Admin reaches users/system/own account only; seniors reach any record; juniors their own.

it('turns admins away from every botanical area but keeps their own account', function (string $url) {
    $this->actingAs(User::factory()->create(['role' => 'admin']))->getJson($url)->assertForbidden();
})->with([
    '/species', '/herbarium-sheets', '/home-data', '/api/digitisation/jobs', '/api/identification-dashboard',
    '/api/labels/history', '/api/annotation-batches', '/api/annotations/export',
]);

it('lets an admin reach the account and admin pages', function () {
    $admin = User::factory()->create(['role' => 'admin']);

    $this->actingAs($admin)->withoutVite()->get('/profile')->assertOk();
    $this->actingAs($admin)->withoutVite()->get('/admin/admin_dashboard')->assertOk();
    $this->actingAs($admin)->get('/species')->assertRedirect('/admin/admin_dashboard');
});

it('fails closed for a role the matrix does not know', function () {
    $this->actingAs(User::factory()->create(['role' => 'something_else']))->getJson('/species')->assertForbidden();
});

it('gives a senior botanist any batch and a junior only their own', function () {
    $owner = User::factory()->create(['role' => 'junior_botanist']);
    $batch = AnnotationBatch::create(['name' => 'b', 'total_entries' => 1, 'owner_id' => $owner->user_id]);
    $url = "/api/annotation-batches/{$batch->batch_id}";

    $this->actingAs(User::factory()->create(['role' => 'junior_botanist']))->getJson($url)->assertForbidden();
    $this->actingAs(User::factory()->create(['role' => 'senior_botanist']))->getJson($url)->assertOk();
    $this->actingAs($owner)->getJson($url)->assertOk();

    $this->actingAs(User::factory()->create(['role' => 'senior_botanist']))
        ->getJson('/api/annotation-batches')->assertJsonCount(1, 'batches');
    $this->actingAs(User::factory()->create(['role' => 'junior_botanist']))
        ->getJson('/api/annotation-batches')->assertJsonCount(0, 'batches');
});

// Rule 1, deny by default: a signed-in route needs an explicit role gate. Only Own Account may be auth-only.
const ACCOUNT_ROUTES = ['logout', 'pending', 'profile', 'profile/*', 'settings', 'settings/*', 'api/user/notifications*', 'api/service-status', 'confirm-password', 'user/*', 'email/*'];

it('has an explicit role gate on every signed-in route', function () {
    $ungated = collect(Route::getRoutes()->getRoutes())
        ->filter(fn ($route) => collect($route->gatherMiddleware())->contains(fn ($m) => is_string($m) && str_starts_with($m, 'auth')))
        ->reject(fn ($route) => collect($route->gatherMiddleware())->contains(fn ($m) => in_array($m, ['botanist', 'is_admin'], true)))
        ->reject(fn ($route) => str_starts_with($route->uri(), '_') || Str::is(ACCOUNT_ROUTES, $route->uri()))
        ->map(fn ($route) => implode('|', $route->methods()).' '.$route->uri())
        ->values()
        ->all();

    expect($ungated)->toBe([]);
});

// Rule 4, no self role change
it('stops an admin changing their own role but lets them change anyone else', function () {
    $admin = User::factory()->create(['role' => 'admin']);
    $other = User::factory()->create(['role' => 'junior_botanist']);
    $fields = fn (User $u, string $role) => ['name' => $u->name, 'role' => $role, 'status' => 'active'];

    $this->actingAs($admin)->put("/admin/users/{$admin->user_id}", $fields($admin, 'junior_botanist'))->assertSessionHasErrors('role');
    expect($admin->fresh()->role)->toBe('admin');

    $this->actingAs($admin)->put("/admin/users/{$other->user_id}", $fields($other, 'senior_botanist'))->assertRedirect();
    expect($other->fresh()->role)->toBe('senior_botanist');
});

// Rule 5, immutable audit log
it('logs a role change with actor and before/after, and refuses to edit or delete the entry', function () {
    $admin = User::factory()->create(['role' => 'admin']);
    $other = User::factory()->create(['role' => 'junior_botanist']);

    $this->actingAs($admin)->put("/admin/users/{$other->user_id}", ['name' => $other->name, 'role' => 'senior_botanist', 'status' => 'active']);

    $entry = AuditLog::where('action', 'user.role_changed')->sole();
    expect($entry->actor_id)->toBe($admin->user_id)
        ->and($entry->subject_id)->toBe((string) $other->user_id)
        ->and($entry->before['role'])->toBe('junior_botanist')
        ->and($entry->after['role'])->toBe('senior_botanist');

    expect(fn () => $entry->update(['action' => 'x']))->toThrow(LogicException::class);
    expect(fn () => $entry->delete())->toThrow(LogicException::class);
});

it('logs approving and declining a registration', function () {
    $admin = User::factory()->create(['role' => 'admin']);
    $a = User::factory()->create(['status' => 'pending']);
    $b = User::factory()->create(['status' => 'pending']);

    $this->actingAs($admin)->post("/admin/users/{$a->user_id}/approve");
    $this->actingAs($admin)->delete("/admin/users/{$b->user_id}/decline");

    expect(AuditLog::pluck('action')->sort()->values()->all())->toBe(['user.approved', 'user.declined']);
});

// Pending: only the holding page (and sign-out); nothing else.
it('confines a pending account to the holding page', function () {
    $pending = User::factory()->create(['status' => 'pending', 'role' => 'junior_botanist']);
    $this->actingAs($pending);

    $this->withoutVite()->get('/pending')->assertOk()->assertInertia(fn ($page) => $page
        ->component('auth/pending')->where('email', $pending->email));

    foreach (['/', '/species', '/profile', '/digitisation', '/admin/admin_dashboard'] as $url) {
        $this->get($url)->assertRedirect('/pending');
    }
    foreach (['/api/digitisation/jobs', '/api/user/notifications'] as $url) {
        $this->getJson($url)->assertForbidden();
    }

    $this->post('/logout')->assertRedirect();
    $this->assertGuest();
});

it('sends an approved user from the holding page to the app', function () {
    $this->actingAs(User::factory()->create(['status' => 'active']))->get('/pending')->assertRedirect('/');
});
