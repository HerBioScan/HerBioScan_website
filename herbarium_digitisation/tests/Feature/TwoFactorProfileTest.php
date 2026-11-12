<?php

use App\Models\User;
use PragmaRX\Google2FA\Google2FA;

// The /profile/two-factor endpoints (TwoFactorProfileController). Fortify's own settings pages are in Settings/.

function confirmedPasswordSession(): array
{
    return ['auth.password_confirmed_at' => time()];
}

function enableTwoFactor(User $user): User
{
    test()->actingAs($user)->withSession(confirmedPasswordSession())->post('/profile/two-factor')->assertRedirect();

    return $user->fresh();
}

beforeEach(function () {
    $this->user = User::factory()->create(['role' => 'junior_botanist']);
});

it('refuses to start setup until the password was confirmed recently', function () {
    $this->actingAs($this->user)->post('/profile/two-factor')->assertRedirect(route('password.confirm'));

    expect($this->user->fresh()->two_factor_secret)->toBeNull();
});

it('generates a secret and recovery codes but is not active until confirmed', function () {
    $this->actingAs($this->user)->withSession(confirmedPasswordSession())
        ->post('/profile/two-factor')->assertSessionHas('status', '2fa-enabled');

    $user = $this->user->fresh();
    expect($user->two_factor_secret)->not->toBeNull()
        ->and($user->two_factor_confirmed_at)->toBeNull()
        ->and($user->recoveryCodes())->toHaveCount(8);

    $this->actingAs($user)->withoutVite()->get('/profile')->assertInertia(fn ($page) => $page
        ->where('twoFactorEnabled', true)->where('twoFactorConfirmed', false));
});

it('serves the QR code and recovery codes to the signed-in user as JSON', function () {
    $user = enableTwoFactor($this->user);

    $this->actingAs($user)->getJson('/profile/two-factor/qr')->assertOk()
        ->assertJsonStructure(['svg', 'url'])
        ->assertJsonPath('url', fn (string $url) => str_starts_with($url, 'otpauth://totp/'));

    $this->actingAs($user)->getJson('/profile/two-factor/recovery-codes')->assertOk()
        ->assertJsonCount(8, 'codes');
});

it('confirms setup with a valid current code', function () {
    $user = enableTwoFactor($this->user);
    $code = (new Google2FA)->getCurrentOtp(decrypt($user->two_factor_secret));

    $this->actingAs($user)->post('/profile/two-factor/confirm', ['code' => $code])
        ->assertSessionHas('status', '2fa-confirmed');

    expect($user->fresh()->two_factor_confirmed_at)->not->toBeNull();
});

it('does not confirm setup with a wrong code', function () {
    $user = enableTwoFactor($this->user);

    $this->actingAs($user)->post('/profile/two-factor/confirm', ['code' => '000000'])->assertSessionHasErrors();

    expect($user->fresh()->two_factor_confirmed_at)->toBeNull();
});

it('requires a code to confirm', function () {
    $this->actingAs(enableTwoFactor($this->user))->post('/profile/two-factor/confirm', [])->assertSessionHasErrors('code');
});

it('disables two-factor and clears the secret, codes and confirmation', function () {
    $user = enableTwoFactor($this->user);
    $user->forceFill(['two_factor_confirmed_at' => now()])->save();

    $this->actingAs($user)->delete('/profile/two-factor')->assertSessionHas('status', '2fa-disabled');

    $user->refresh();
    expect($user->two_factor_secret)->toBeNull()
        ->and($user->two_factor_recovery_codes)->toBeNull()
        ->and($user->two_factor_confirmed_at)->toBeNull();
});

it('reports whether the password confirmation is still fresh', function () {
    $this->actingAs($this->user)->getJson('/profile/two-factor/password-confirmed')
        ->assertOk()->assertJson(['confirmed' => false]);

    $this->actingAs($this->user)->withSession(confirmedPasswordSession())->getJson('/profile/two-factor/password-confirmed')
        ->assertJson(['confirmed' => true]);

    $stale = ['auth.password_confirmed_at' => time() - config('auth.password_timeout', 10800) - 60];
    $this->actingAs($this->user)->withSession($stale)->getJson('/profile/two-factor/password-confirmed')
        ->assertJson(['confirmed' => false]);
});

it('turns guests away from every two-factor endpoint', function () {
    $this->getJson('/profile/two-factor/qr')->assertUnauthorized();
    $this->getJson('/profile/two-factor/recovery-codes')->assertUnauthorized();
    $this->getJson('/profile/two-factor/password-confirmed')->assertUnauthorized();
    $this->postJson('/profile/two-factor/confirm', ['code' => '123456'])->assertUnauthorized();
    $this->deleteJson('/profile/two-factor')->assertUnauthorized();
});
