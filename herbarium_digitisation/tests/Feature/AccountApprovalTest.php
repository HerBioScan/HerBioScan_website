<?php

use App\Models\User;
use App\Notifications\AccountApproved;
use App\Notifications\AccountRequestDeclined;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Support\Facades\Notification;

beforeEach(function () {
    Notification::fake();
    $this->admin = User::factory()->create(['role' => 'admin', 'status' => 'active']);
});

test('pending users can sign in but only reach the holding page', function () {
    User::factory()->create([
        'email'    => 'pending@example.com',
        'password' => bcrypt('Password1!'),
        'status'   => 'pending',
    ]);

    $this->post('/login', ['email' => 'pending@example.com', 'password' => 'Password1!'])
        ->assertSessionHasNoErrors();

    $this->assertAuthenticated();
    $this->get('/')->assertRedirect('/pending');
    $this->withoutVite()->get('/pending')->assertOk();
});

test('admin can approve a pending request, which emails a set-password link', function () {
    $pending = User::factory()->create(['status' => 'pending']);

    $this->actingAs($this->admin)
        ->post("/admin/users/{$pending->user_id}/approve")
        ->assertRedirect();

    expect($pending->fresh()->status)->toBe('active');
    Notification::assertSentTo($pending, AccountApproved::class);
});

test('admin can decline a pending request, which deletes it and emails the requester', function () {
    $pending = User::factory()->create(['status' => 'pending', 'email' => 'nope@example.com']);

    $this->actingAs($this->admin)
        ->delete("/admin/users/{$pending->user_id}/decline")
        ->assertRedirect();

    $this->assertDatabaseMissing('users', ['email' => 'nope@example.com']);
    Notification::assertSentTo(
        new AnonymousNotifiable,
        AccountRequestDeclined::class,
        fn ($notification, $channels, $notifiable) => $notifiable->routes['mail'] === 'nope@example.com',
    );
});

test('approve and decline only work on pending accounts', function () {
    $active = User::factory()->create(['status' => 'active']);

    $this->actingAs($this->admin)->post("/admin/users/{$active->user_id}/approve")->assertStatus(422);
    $this->actingAs($this->admin)->delete("/admin/users/{$active->user_id}/decline")->assertStatus(422);

    $this->assertDatabaseHas('users', ['user_id' => $active->user_id]);
});

test('admin can delete another account but not their own', function () {
    $other = User::factory()->create(['status' => 'active']);

    $this->actingAs($this->admin)->delete("/admin/users/{$other->user_id}")->assertRedirect();
    $this->assertDatabaseMissing('users', ['user_id' => $other->user_id]);

    $this->actingAs($this->admin)->delete("/admin/users/{$this->admin->user_id}")->assertStatus(422);
    $this->assertDatabaseHas('users', ['user_id' => $this->admin->user_id]);
});

test('non-admins cannot delete accounts', function () {
    $staff = User::factory()->create(['role' => 'junior_botanist', 'status' => 'active']);
    $other = User::factory()->create(['status' => 'active']);

    $this->actingAs($staff)->delete("/admin/users/{$other->user_id}");

    $this->assertDatabaseHas('users', ['user_id' => $other->user_id]);
});

test('non-admins cannot approve requests', function () {
    $staff = User::factory()->create(['role' => 'junior_botanist', 'status' => 'active']);
    $pending = User::factory()->create(['status' => 'pending']);

    $this->actingAs($staff)->post("/admin/users/{$pending->user_id}/approve");

    expect($pending->fresh()->status)->toBe('pending');
    Notification::assertNothingSent();
});
