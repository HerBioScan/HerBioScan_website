<?php

use App\Events\NotificationUpdated;
use App\Models\User;
use App\Notifications\DigitisationStatusChanged;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;

beforeEach(function () {
    Event::fake([NotificationUpdated::class]);
    $this->user = User::factory()->create(['role' => 'junior_botanist']);
    $this->other = User::factory()->create(['role' => 'junior_botanist']);
});

function notifyStatus(User $user, string $jobId, string $status = 'completed'): void
{
    $user->notify(new DigitisationStatusChanged($jobId, "Run {$jobId}", $status, null));
}

it('lists only the signed-in user\'s notifications with an unread count', function () {
    notifyStatus($this->user, 'mine-1');
    notifyStatus($this->user, 'mine-2', 'failed');
    notifyStatus($this->other, 'theirs-1');

    $json = $this->actingAs($this->user)->getJson('/api/user/notifications')->assertOk()->json();

    expect($json['unread_count'])->toBe(2)
        ->and(collect($json['notifications'])->pluck('data.job_id')->all())->toEqualCanonicalizing(['mine-1', 'mine-2'])
        ->and($json['notifications'][0]['kind'])->toBe('DigitisationStatusChanged');
});

it('caps the list at 20 but still counts every unread one', function () {
    foreach (range(1, 25) as $i) {
        notifyStatus($this->user, "job-{$i}");
    }

    $json = $this->actingAs($this->user)->getJson('/api/user/notifications')->json();

    expect($json['notifications'])->toHaveCount(20)->and($json['unread_count'])->toBe(25);
});

it('marks one notification read and broadcasts the new unread count', function () {
    notifyStatus($this->user, 'a');
    notifyStatus($this->user, 'b');
    $first = $this->user->notifications()->first();

    $this->actingAs($this->user)->postJson("/api/user/notifications/{$first->id}/mark-read")
        ->assertOk()->assertJson(['success' => true]);

    expect($this->user->unreadNotifications()->count())->toBe(1)
        ->and($first->fresh()->read_at)->not->toBeNull();
    Event::assertDispatched(NotificationUpdated::class);
});

it('404s when marking another user\'s or an unknown notification, and leaves theirs unread', function () {
    notifyStatus($this->other, 'theirs');
    $theirs = $this->other->notifications()->first();

    $this->actingAs($this->user)->postJson("/api/user/notifications/{$theirs->id}/mark-read")->assertNotFound();
    $this->actingAs($this->user)->postJson('/api/user/notifications/'.Str::uuid().'/mark-read')->assertNotFound();

    expect($theirs->fresh()->read_at)->toBeNull();
    Event::assertNotDispatched(NotificationUpdated::class);
});

it('404s, not 500s, on a malformed notification id', function () {
    $this->actingAs($this->user)->postJson('/api/user/notifications/not-a-real-id/mark-read')->assertNotFound();
    Event::assertNotDispatched(NotificationUpdated::class);
});

it('marks all of the user\'s notifications read without touching anyone else\'s', function () {
    notifyStatus($this->user, 'a');
    notifyStatus($this->user, 'b');
    notifyStatus($this->other, 'c');

    $this->actingAs($this->user)->postJson('/api/user/notifications/mark-read')
        ->assertOk()->assertJson(['success' => true]);

    expect($this->user->unreadNotifications()->count())->toBe(0)
        ->and($this->other->unreadNotifications()->count())->toBe(1);
    Event::assertDispatched(NotificationUpdated::class);
});

it('turns guests away', function () {
    $this->getJson('/api/user/notifications')->assertUnauthorized();
    $this->postJson('/api/user/notifications/mark-read')->assertUnauthorized();
});
