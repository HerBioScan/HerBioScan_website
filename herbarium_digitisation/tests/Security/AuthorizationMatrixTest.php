<?php

use App\Models\ExtractJob;
use App\Models\OcrAnnotation;
use App\Models\User;
use Illuminate\Support\Facades\Http;

// Findings from docs/SECURITY_TESTING_PLAN.md (IDs A1-A13 / M-H*). Each test asserts the SECURE behaviour,
// so a failure here is an open finding, not a broken test. Grouped so CI can report them separately
// (`pest --group=security-findings`) without blocking the regular suite until they are fixed.

beforeEach(function () {
    Http::fake();
    $this->owner = User::factory()->create(['role' => 'junior_botanist', 'status' => 'active']);
    $this->other = User::factory()->create(['role' => 'senior_botanist', 'status' => 'active']);
});

function pendingReviewJobFor(User $user, string $externalId): ExtractJob
{
    return ExtractJob::create([
        'external_job_id' => $externalId,
        'job_name' => 'Owner run',
        'user_id' => $user->user_id,
        'status' => 'accepted',
        'iqc_status' => 'completed',
        'ocr_status' => 'pending',
        'progress_step' => 'quality_check_pass_waiting_submission',
    ]);
}

it('A1: does not list another user\'s jobs in the jobs summary', function () {
    $job = pendingReviewJobFor($this->owner, 'sec-a1-job');

    $ids = collect($this->actingAs($this->other)->getJson('/api/digitisation/jobs?per_page=200')->json('data'))
        ->pluck('job_id');

    expect($ids)->not->toContain($job->external_job_id);
})->group('security-findings');

it('A2: refuses to delete another user\'s pending-review job', function () {
    $job = pendingReviewJobFor($this->owner, 'sec-a2-delete');

    $status = $this->actingAs($this->other)->deleteJson("/api/digitisation/jobs/{$job->external_job_id}")->status();

    expect($status)->toBeIn([403, 404]);
    expect(ExtractJob::whereKey($job->job_id)->exists())->toBeTrue();
})->group('security-findings');

it('A2: refuses to read another user\'s job status', function () {
    $job = pendingReviewJobFor($this->owner, 'sec-a2-status');

    $status = $this->actingAs($this->other)->getJson("/api/digitisation/jobs/{$job->external_job_id}/status")->status();

    expect($status)->toBeIn([403, 404]);
})->group('security-findings');

it('A3: refuses to read or import another user\'s results by integer job id', function () {
    $job = ExtractJob::create([
        'external_job_id' => 'sec-a3-results',
        'job_name' => 'Completed run',
        'user_id' => $this->owner->user_id,
        'status' => 'completed',
        'iqc_status' => 'completed',
        'result_files' => ['results.json'],
    ]);

    $this->actingAs($this->other);

    expect($this->getJson("/api/digitisation/{$job->job_id}/results/json")->status())->toBeIn([403, 404]);
    expect($this->postJson("/api/digitisation/{$job->job_id}/results")->status())->toBeIn([403, 404]);
})->group('security-findings');

it('A5: refuses to edit or delete another user\'s standalone annotation', function () {
    $annotation = OcrAnnotation::create([
        'raw_ocr_text' => 'Family: Dipterocarpaceae',
        'edited_details' => ['family' => 'Dipterocarpaceae'],
        'annotator_id' => $this->owner->user_id,
    ]);

    $this->actingAs($this->other);

    $update = $this->putJson("/api/annotations/{$annotation->annotation_id}", [
        'raw_ocr_text' => 'tampered',
        'edited_details' => ['family' => 'tampered'],
    ]);
    expect($update->status())->toBe(403);

    expect($this->deleteJson("/api/annotations/{$annotation->annotation_id}")->status())->toBe(403);
    expect(OcrAnnotation::find($annotation->annotation_id)?->raw_ocr_text)->toBe('Family: Dipterocarpaceae');
})->group('security-findings');

it('A10: does not let a staff user promote themselves through the profile form', function () {
    $this->actingAs($this->other)->post('/profile', [
        'name' => $this->other->name,
        'email' => $this->other->email,
        'role' => 'admin',
        'status' => 'active',
    ]);

    expect($this->other->fresh()->role)->toBe('senior_botanist');
})->group('security-findings');

it('A10: keeps staff users out of the admin pipeline settings', function () {
    $this->actingAs($this->other)->post('/admin/pipeline-settings', ['iqc_enabled' => false])
        ->assertRedirect(route('dashboard'));
})->group('security-findings');

it('A13: does not serve the species lookups to guests', function (string $uri) {
    $status = $this->getJson($uri)->status();

    expect($status)->toBe(401);
})->with([
    '/api/species-labels',
    '/api/species-check?name=Shorea',
    '/api/geoname-lookup?q=Kuching',
])->group('security-findings');

it('M-H6: requires the current password to change the account email', function () {
    $this->actingAs($this->other)->post('/profile', [
        'name' => $this->other->name,
        'email' => 'attacker@example.com',
    ]);

    expect($this->other->fresh()->email)->not->toBe('attacker@example.com');
})->group('security-findings');

it('M-H6: requires password confirmation to disable two-factor authentication', function () {
    $this->other->forceFill([
        'two_factor_secret' => encrypt('SECRETSECRETSECR'),
        'two_factor_recovery_codes' => encrypt(json_encode(['a-b'])),
        'two_factor_confirmed_at' => now(),
    ])->save();

    $this->actingAs($this->other)->deleteJson('/profile/two-factor');

    expect($this->other->fresh()->two_factor_secret)->not->toBeNull();
})->group('security-findings');
