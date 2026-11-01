<?php

use App\Models\IdentificationRequest;
use App\Models\User;

beforeEach(function () {
    // image_url is a signed S3 URL; signing is offline but needs credentials configured.
    config([
        'filesystems.disks.s3.key' => 'test',
        'filesystems.disks.s3.secret' => 'test',
        'filesystems.disks.s3.region' => 'us-east-1',
        'filesystems.disks.s3.bucket' => 'test',
        'filesystems.disks.s3.endpoint' => 'http://localhost:8333',
        'filesystems.disks.s3.use_path_style_endpoint' => true,
    ]);
});

function makeDashboardJob(int $userId, string $status, array $extra = []): IdentificationRequest
{
    return IdentificationRequest::create(array_merge([
        'user_id' => $userId,
        'image_path' => 'identification_pipeline/uploads/test.jpg',
        'status' => $status,
    ], $extra));
}

it('paginates newest first and returns meta', function () {
    $user = User::factory()->create();
    foreach (range(1, 11) as $i) {
        $job = makeDashboardJob($user->user_id, 'completed');
        $job->forceFill(['created_at' => now()->subMinutes(20 - $i)])->save();
    }

    $page1 = $this->actingAs($user)->getJson('/api/identification-dashboard?per_page=9&page=1')->assertOk();
    $page2 = $this->actingAs($user)->getJson('/api/identification-dashboard?per_page=9&page=2')->assertOk();

    expect($page1->json('data'))->toHaveCount(9)
        ->and($page1->json('meta'))->toMatchArray(['current_page' => 1, 'last_page' => 2, 'per_page' => 9, 'total' => 11])
        ->and($page2->json('data'))->toHaveCount(2)
        ->and($page1->json('data.0.id'))->toBeGreaterThan($page1->json('data.8.id'));
});

it('clamps per_page', function () {
    $user = User::factory()->create();
    makeDashboardJob($user->user_id, 'completed');

    $this->actingAs($user)->getJson('/api/identification-dashboard?per_page=0')
        ->assertOk()->assertJsonPath('meta.per_page', 1);
    $this->actingAs($user)->getJson('/api/identification-dashboard?per_page=9999')
        ->assertOk()->assertJsonPath('meta.per_page', 200);
});

it('filters by category and keeps counts independent of filter and page', function () {
    $user = User::factory()->create();
    makeDashboardJob($user->user_id, 'completed');
    makeDashboardJob($user->user_id, 'corrected');
    makeDashboardJob($user->user_id, 'failed');
    makeDashboardJob($user->user_id, 'pending');
    makeDashboardJob($user->user_id, 'processing');

    $expected = ['successful' => 2, 'processing' => 2, 'failed' => 1, 'all' => 5];

    foreach (['successful' => 2, 'processing' => 2, 'failed' => 1, 'all' => 5] as $filter => $total) {
        $this->actingAs($user)->getJson("/api/identification-dashboard?filter={$filter}&per_page=1")
            ->assertOk()
            ->assertJsonPath('meta.total', $total)
            ->assertJsonPath('counts', $expected);
    }
});

it('limits junior botanists to their own jobs', function () {
    $me = User::factory()->create(['role' => 'junior_botanist']);
    $other = User::factory()->create();
    $mine = makeDashboardJob($me->user_id, 'completed');
    $shared = makeDashboardJob($other->user_id, 'completed', ['is_shared' => true]);

    $response = $this->actingAs($me)->getJson('/api/identification-dashboard')->assertOk();

    expect(collect($response->json('data'))->pluck('id')->all())->toBe([$mine->id])
        ->and($response->json('counts.all'))->toBe(1);

    $this->actingAs($me)->getJson("/api/identification-status/{$shared->id}")->assertNotFound();
    $this->actingAs($me)->postJson("/api/identify/{$shared->id}/retry")->assertNotFound();
});

it('only includes own and shared jobs', function () {
    $me = User::factory()->create(['role' => 'senior_botanist']);
    $other = User::factory()->create();
    $mine = makeDashboardJob($me->user_id, 'completed');
    $shared = makeDashboardJob($other->user_id, 'completed', ['is_shared' => true]);
    makeDashboardJob($other->user_id, 'completed');

    $response = $this->actingAs($me)->getJson('/api/identification-dashboard')->assertOk();

    expect(collect($response->json('data'))->pluck('id')->sort()->values()->all())
        ->toBe(collect([$mine->id, $shared->id])->sort()->values()->all())
        ->and($response->json('counts.all'))->toBe(2);
});
