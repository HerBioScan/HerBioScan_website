<?php

use App\Models\ExtractJob;
use App\Models\ExtractJobImage;
use App\Models\User;

// PATCH /api/digitisation/jobs/{job}/images/{image}/correction (DigitisationController::saveImageCorrection).
// The rotate-then-lock-on-submit rule itself lives in SubmissionRotationTest.

beforeEach(function () {
    $this->owner = User::factory()->create(['role' => 'junior_botanist']);
    $this->job = ExtractJob::create([
        'external_job_id' => 'job-correction-001',
        'job_name' => 'Correction Run',
        'status' => 'pending',
        'iqc_status' => 'completed',
        'progress_step' => 'quality_check_pass_waiting_submission',
        'user_id' => $this->owner->user_id,
    ]);
    $this->image = ExtractJobImage::create([
        'job_id' => $this->job->job_id,
        'original_filename' => 'sheet.png',
        'stored_path' => 'run/sheet.png',
        'accepted_for_submission' => true,
    ]);
    $this->url = "/api/digitisation/jobs/{$this->job->external_job_id}/images/{$this->image->image_id}/correction";
});

it('stores a rotation and reports the effective one', function () {
    $this->actingAs($this->owner)->patchJson($this->url, ['rotation' => 270])
        ->assertOk()
        ->assertJson(['image_id' => $this->image->image_id, 'manual_rotation' => 270, 'effective_rotation' => 270]);

    expect($this->image->refresh()->manual_rotation)->toBe(270);

    $this->actingAs($this->owner)->patchJson($this->url, ['rotation' => 0])->assertOk()->assertJson(['effective_rotation' => 0]);
});

it('stores accept and reject overrides independently of the rotation', function () {
    $this->actingAs($this->owner)->patchJson($this->url, ['rotation' => 90])->assertOk();

    $this->actingAs($this->owner)->patchJson($this->url, ['override_decision' => 'reject'])
        ->assertOk()->assertJson(['override_decision' => 'reject', 'manual_rotation' => 90]);

    $this->actingAs($this->owner)->patchJson($this->url, ['override_decision' => 'accept'])
        ->assertOk()->assertJson(['override_decision' => 'accept']);

    expect($this->image->refresh()->user_override_decision)->toBe('accept');
});

it('still takes a reject override after the batch is submitted', function () {
    $this->job->update(['progress_step' => 'quality_check_pass_dual_submitted']);

    $this->actingAs($this->owner)->patchJson($this->url, ['override_decision' => 'reject'])->assertOk();

    expect($this->image->refresh()->user_override_decision)->toBe('reject');
});

it('rejects an invalid payload with 422 and changes nothing', function (array $payload, string $field) {
    $this->actingAs($this->owner)->patchJson($this->url, $payload)
        ->assertStatus(422)->assertJsonValidationErrors($field, 'errors');

    $this->image->refresh();
    expect($this->image->manual_rotation)->toBeNull()->and($this->image->user_override_decision)->toBeNull();
})->with([
    'rotation not a right angle' => [['rotation' => 45], 'rotation'],
    'rotation not a number' => [['rotation' => 'left'], 'rotation'],
    'negative rotation' => [['rotation' => -90], 'rotation'],
    'unknown override' => [['override_decision' => 'maybe'], 'override_decision'],
]);

it('treats an empty body as a no-op', function () {
    $this->actingAs($this->owner)->patchJson($this->url, [])->assertOk();

    expect($this->image->refresh()->manual_rotation)->toBeNull();
});

it('404s for an unknown job, an unknown image, or an image from another job', function () {
    $otherJob = ExtractJob::create(['external_job_id' => 'job-correction-002', 'job_name' => 'Other', 'status' => 'pending', 'user_id' => $this->owner->user_id]);
    $otherImage = ExtractJobImage::create(['job_id' => $otherJob->job_id, 'original_filename' => 'o.png', 'stored_path' => 'o.png', 'accepted_for_submission' => true]);

    $this->actingAs($this->owner)->patchJson('/api/digitisation/jobs/nope/images/1/correction', ['rotation' => 90])->assertNotFound();
    $this->actingAs($this->owner)->patchJson("/api/digitisation/jobs/{$this->job->external_job_id}/images/999999/correction", ['rotation' => 90])->assertNotFound();
    $this->actingAs($this->owner)->patchJson("/api/digitisation/jobs/{$this->job->external_job_id}/images/{$otherImage->image_id}/correction", ['rotation' => 90])->assertNotFound();

    expect($otherImage->refresh()->manual_rotation)->toBeNull();
});

it('hides another user\'s job from a junior but not from a senior botanist', function () {
    $junior = User::factory()->create(['role' => 'junior_botanist']);
    $senior = User::factory()->create(['role' => 'senior_botanist']);

    $this->actingAs($junior)->patchJson($this->url, ['rotation' => 90])->assertNotFound();
    expect($this->image->refresh()->manual_rotation)->toBeNull();

    $this->actingAs($senior)->patchJson($this->url, ['rotation' => 90])->assertOk();
    expect($this->image->refresh()->manual_rotation)->toBe(90);
});

it('is closed to admins and guests', function () {
    $this->actingAs(User::factory()->create(['role' => 'admin']))->patchJson($this->url, ['rotation' => 90])->assertForbidden();
    auth()->logout();
    $this->patchJson($this->url, ['rotation' => 90])->assertUnauthorized();

    expect($this->image->refresh()->manual_rotation)->toBeNull();
});

describe('ExtractJobImage decisions', function () {
    it('lets a user override beat the automatic IQC decision in either direction', function (?string $override, bool $iqcAccepted, bool $expected) {
        $image = new ExtractJobImage(['accepted_for_submission' => $iqcAccepted, 'user_override_decision' => $override]);

        expect($image->effectivelyAccepted())->toBe($expected);
    })->with([
        'reject beats an IQC pass' => ['reject', true, false],
        'accept beats an IQC fail' => ['accept', false, true],
        'no override follows IQC pass' => [null, true, true],
        'no override follows IQC fail' => [null, false, false],
    ]);

    it('defaults to no rotation and analyses the original until an upright copy exists', function () {
        $image = new ExtractJobImage(['stored_path' => 'run/a.png']);

        expect($image->effectiveRotation())->toBe(0)->and($image->analysedPath())->toBe('run/a.png');

        $image->upright_path = 'run/upright_a.png';
        expect($image->analysedPath())->toBe('run/upright_a.png');
    });
});
