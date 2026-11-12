<?php

use App\Models\AuditLog;
use App\Models\User;
use App\Notifications\NewAccountInvitation;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Storage;

// Account create / update / delete: what is written, what is audited. Approve, decline and role changes
// are already covered in RbacMatrixTest and AccountApprovalTest.

beforeEach(function () {
    Notification::fake();
    $this->admin = User::factory()->create(['role' => 'admin']);
});

describe('creating an account', function () {
    it('creates an active, verified account with an unusable password and emails an invitation', function () {
        $this->actingAs($this->admin)
            ->post('/admin/users', ['name' => 'New Person', 'email' => 'new@example.com', 'role' => 'senior_botanist'])
            ->assertRedirect(route('admin_dashboard'))
            ->assertSessionHas('status', 'user-created');

        $user = User::where('email', 'new@example.com')->sole();
        expect($user->status)->toBe('active')
            ->and($user->role)->toBe('senior_botanist')
            ->and($user->email_verified_at)->not->toBeNull()
            ->and(Hash::check('password', $user->password))->toBeFalse();
        Notification::assertSentTo($user, NewAccountInvitation::class);

        $entry = AuditLog::where('action', 'user.created')->sole();
        expect($entry->actor_id)->toBe($this->admin->user_id)
            ->and($entry->subject_id)->toBe((string) $user->user_id)
            ->and($entry->before)->toBeNull()
            ->and($entry->after)->toBe(['role' => 'senior_botanist', 'status' => 'active']);
    });

    it('rejects a duplicate email, an unknown role and a missing name, creating and auditing nothing', function (array $payload, string $field) {
        User::factory()->create(['email' => 'taken@example.com']);

        $this->actingAs($this->admin)->post('/admin/users', $payload + ['name' => 'X', 'email' => 'fresh@example.com', 'role' => 'junior_botanist'])
            ->assertSessionHasErrors($field);

        expect(AuditLog::count())->toBe(0);
        Notification::assertNothingSent();
    })->with([
        'duplicate email' => [['email' => 'taken@example.com'], 'email'],
        'unknown role' => [['role' => 'superuser'], 'role'],
        'empty name' => [['name' => ''], 'name'],
        'malformed email' => [['email' => 'not-an-email'], 'email'],
    ]);
});

describe('updating an account', function () {
    beforeEach(function () {
        $this->target = User::factory()->create(['role' => 'junior_botanist', 'status' => 'active', 'name' => 'Before']);
    });

    function putUser(User $actor, User $target, array $changes)
    {
        return test()->actingAs($actor)->put("/admin/users/{$target->user_id}", $changes + [
            'name' => $target->name, 'role' => $target->role, 'status' => $target->status,
        ]);
    }

    it('audits a status-only change as user.status_changed with before and after', function () {
        putUser($this->admin, $this->target, ['status' => 'inactive'])->assertRedirect(route('admin_dashboard'));

        $entry = AuditLog::sole();
        expect($entry->action)->toBe('user.status_changed')
            ->and($entry->before)->toBe(['role' => 'junior_botanist', 'status' => 'active'])
            ->and($entry->after)->toBe(['role' => 'junior_botanist', 'status' => 'inactive'])
            ->and($this->target->fresh()->status)->toBe('inactive');
    });

    it('records one role_changed entry when role and status change together', function () {
        putUser($this->admin, $this->target, ['role' => 'senior_botanist', 'status' => 'inactive']);

        expect(AuditLog::sole()->action)->toBe('user.role_changed');
    });

    it('writes no audit entry for a rename or a no-op save', function () {
        putUser($this->admin, $this->target, ['name' => 'After']);
        putUser($this->admin, $this->target->fresh(), []);

        expect($this->target->fresh()->name)->toBe('After')->and(AuditLog::count())->toBe(0);
    });

    it('never changes the email, even if one is sent', function () {
        $email = $this->target->email;

        putUser($this->admin, $this->target, ['email' => 'hijack@example.com']);

        expect($this->target->fresh()->email)->toBe($email);
    });

    it('lets an admin change their own status and name but not their own role', function () {
        putUser($this->admin, $this->admin, ['name' => 'Renamed Admin'])->assertSessionHasNoErrors();
        putUser($this->admin, $this->admin, ['role' => 'junior_botanist'])->assertSessionHasErrors('role');

        expect($this->admin->fresh())->name->toBe('Renamed Admin')->role->toBe('admin');
    });

    it('rejects an invalid role, a pending status and an unknown user', function () {
        putUser($this->admin, $this->target, ['role' => 'root'])->assertSessionHasErrors('role');
        putUser($this->admin, $this->target, ['status' => 'pending'])->assertSessionHasErrors('status');
        $this->actingAs($this->admin)->put('/admin/users/999999', ['name' => 'x', 'role' => 'admin', 'status' => 'active'])->assertNotFound();

        expect(AuditLog::count())->toBe(0);
    });

    it('stores a new photo, replaces and deletes the old one, and can remove it', function () {
        putUser($this->admin, $this->target, ['photo' => UploadedFile::fake()->image('one.jpg')]);
        $first = $this->target->fresh()->profile_photo;
        Storage::disk('s3')->assertExists($first);

        putUser($this->admin, $this->target->fresh(), ['photo' => UploadedFile::fake()->image('two.jpg')]);
        $second = $this->target->fresh()->profile_photo;
        Storage::disk('s3')->assertMissing($first);
        Storage::disk('s3')->assertExists($second);

        putUser($this->admin, $this->target->fresh(), ['remove_photo' => true]);
        expect($this->target->fresh()->profile_photo)->toBeNull();
        Storage::disk('s3')->assertMissing($second);
    });

    it('refuses a non-image or oversized photo', function () {
        putUser($this->admin, $this->target, ['photo' => UploadedFile::fake()->create('x.pdf', 10, 'application/pdf')])->assertSessionHasErrors('photo');
        putUser($this->admin, $this->target, ['photo' => UploadedFile::fake()->image('big.jpg')->size(3000)])->assertSessionHasErrors('photo');
    });
});

describe('deleting an account', function () {
    it('deletes it, removes its photo and audits a snapshot of what was removed', function () {
        $victim = User::factory()->create(['role' => 'senior_botanist', 'status' => 'inactive', 'email' => 'gone@example.com']);
        Storage::disk('s3')->put('profile-photos/gone.jpg', 'x');
        $victim->forceFill(['profile_photo' => 'profile-photos/gone.jpg'])->save();

        $this->actingAs($this->admin)->delete("/admin/users/{$victim->user_id}")->assertRedirect();

        expect(User::find($victim->user_id))->toBeNull();
        Storage::disk('s3')->assertMissing('profile-photos/gone.jpg');
        $entry = AuditLog::where('action', 'user.deleted')->sole();
        expect($entry->actor_id)->toBe($this->admin->user_id)
            ->and($entry->subject_id)->toBe((string) $victim->user_id)
            ->and($entry->before)->toBe(['email' => 'gone@example.com', 'role' => 'senior_botanist', 'status' => 'inactive'])
            ->and($entry->after)->toBeNull();
    });

    it('refuses to delete the acting admin and audits nothing', function () {
        $this->actingAs($this->admin)->delete("/admin/users/{$this->admin->user_id}")->assertStatus(422);

        expect(User::find($this->admin->user_id))->not->toBeNull()->and(AuditLog::count())->toBe(0);
    });
});
