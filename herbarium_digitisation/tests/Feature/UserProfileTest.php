<?php

use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;

beforeEach(function () {
    $this->user = User::factory()->create([
        'name' => 'Old Name', 'email' => 'old@example.com', 'password' => 'OldPassword1!', 'locale' => 'en', 'role' => 'junior_botanist',
    ]);
});

function postProfile(User $user, array $data)
{
    return test()->actingAs($user)->post('/profile', $data + ['name' => $user->name, 'email' => $user->email]);
}

describe('profile update', function () {
    it('updates name, email and language', function () {
        postProfile($this->user, ['name' => 'New Name', 'email' => 'new@example.com', 'locale' => 'ms'])
            ->assertRedirect()->assertSessionHas('status', 'profile-updated');

        expect($this->user->fresh())->name->toBe('New Name')->email->toBe('new@example.com')->locale->toBe('ms');
    });

    it('leaves the language alone when none is sent, and rejects an unsupported one', function () {
        postProfile($this->user, ['name' => 'Renamed']);
        expect($this->user->fresh()->locale)->toBe('en');

        postProfile($this->user, ['locale' => 'fr'])->assertSessionHasErrors('locale');
    });

    it('requires a name and a valid, unique email, but lets you keep your own', function () {
        User::factory()->create(['email' => 'taken@example.com']);

        postProfile($this->user, ['name' => ''])->assertSessionHasErrors('name');
        postProfile($this->user, ['email' => 'nope'])->assertSessionHasErrors('email');
        postProfile($this->user, ['email' => 'taken@example.com'])->assertSessionHasErrors('email');
        postProfile($this->user, ['email' => 'old@example.com'])->assertSessionHasNoErrors();
    });

    it('works for admins too, since the account page is open to every role', function () {
        postProfile(User::factory()->create(['role' => 'admin']), ['name' => 'Admin Renamed'])->assertSessionHasNoErrors();
    });

    it('turns guests away', function () {
        $this->post('/profile', ['name' => 'x', 'email' => 'x@example.com'])->assertRedirect(route('login'));
    });
});

describe('password change through the profile', function () {
    it('needs the current password', function (array $extra, string $field) {
        postProfile($this->user, ['password' => 'BrandNewPass1!', 'password_confirmation' => 'BrandNewPass1!'] + $extra)
            ->assertSessionHasErrors($field);

        expect(Hash::check('OldPassword1!', $this->user->fresh()->password))->toBeTrue();
    })->with([
        'no current password' => [[], 'current_password'],
        'wrong current password' => [['current_password' => 'wrong'], 'current_password'],
    ]);

    it('rejects a new password equal to the current one, a short one, and an unconfirmed one', function () {
        postProfile($this->user, ['current_password' => 'OldPassword1!', 'password' => 'OldPassword1!', 'password_confirmation' => 'OldPassword1!'])
            ->assertSessionHasErrors('password');
        postProfile($this->user, ['current_password' => 'OldPassword1!', 'password' => 'short', 'password_confirmation' => 'short'])
            ->assertSessionHasErrors('password');
        postProfile($this->user, ['current_password' => 'OldPassword1!', 'password' => 'BrandNewPass1!', 'password_confirmation' => 'different'])
            ->assertSessionHasErrors('password');

        expect(Hash::check('OldPassword1!', $this->user->fresh()->password))->toBeTrue();
    });

    it('changes the password (hashed) when the current one is right', function () {
        postProfile($this->user, ['current_password' => 'OldPassword1!', 'password' => 'BrandNewPass1!', 'password_confirmation' => 'BrandNewPass1!'])
            ->assertSessionHasNoErrors();

        $hash = $this->user->fresh()->password;
        expect($hash)->not->toBe('BrandNewPass1!')->and(Hash::check('BrandNewPass1!', $hash))->toBeTrue();
    });

    it('does not touch the password when the field is left blank', function () {
        postProfile($this->user, ['password' => '', 'password_confirmation' => '', 'name' => 'Same Password']);

        expect(Hash::check('OldPassword1!', $this->user->fresh()->password))->toBeTrue();
    });

    it('does not apply other edits when the password step is refused', function () {
        postProfile($this->user, ['name' => 'Should Not Save', 'password' => 'BrandNewPass1!', 'password_confirmation' => 'BrandNewPass1!'])
            ->assertSessionHasErrors('current_password');

        expect($this->user->fresh()->name)->toBe('Old Name');
    });
});

describe('profile photo', function () {
    it('stores a photo and deletes the previous one when replaced', function () {
        postProfile($this->user, ['photo' => UploadedFile::fake()->image('a.jpg')]);
        $first = $this->user->fresh()->profile_photo;
        Storage::disk('s3')->assertExists($first);

        postProfile($this->user->fresh(), ['photo' => UploadedFile::fake()->image('b.jpg')]);
        $second = $this->user->fresh()->profile_photo;

        expect($second)->not->toBe($first);
        Storage::disk('s3')->assertMissing($first);
        Storage::disk('s3')->assertExists($second);
    });

    it('removes the photo on request', function () {
        postProfile($this->user, ['photo' => UploadedFile::fake()->image('a.jpg')]);
        $path = $this->user->fresh()->profile_photo;

        postProfile($this->user->fresh(), ['remove_photo' => true]);

        expect($this->user->fresh()->profile_photo)->toBeNull();
        Storage::disk('s3')->assertMissing($path);
    });

    it('refuses a non-image and anything over 2 MB', function () {
        postProfile($this->user, ['photo' => UploadedFile::fake()->create('x.pdf', 10, 'application/pdf')])->assertSessionHasErrors('photo');
        postProfile($this->user, ['photo' => UploadedFile::fake()->image('big.jpg')->size(2500)])->assertSessionHasErrors('photo');

        expect($this->user->fresh()->profile_photo)->toBeNull();
    });
});

describe('language endpoint', function () {
    it('saves a supported language and answers 204', function (string $locale) {
        $this->actingAs($this->user)->patchJson('/profile/locale', ['locale' => $locale])->assertNoContent();

        expect($this->user->fresh()->locale)->toBe($locale);
    })->with(['en', 'zh', 'ms']);

    it('rejects a missing or unsupported language', function () {
        $this->actingAs($this->user)->patchJson('/profile/locale', [])->assertUnprocessable();
        $this->actingAs($this->user)->patchJson('/profile/locale', ['locale' => 'fr'])->assertUnprocessable();

        expect($this->user->fresh()->locale)->toBe('en');
    });

    it('turns guests away', function () {
        $this->patchJson('/profile/locale', ['locale' => 'ms'])->assertUnauthorized();
    });
});
