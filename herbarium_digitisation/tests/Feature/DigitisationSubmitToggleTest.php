<?php

use App\Models\ExtractJob;
use App\Models\PipelineSetting;
use App\Services\UploadStorageService;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Http;
use App\Models\User;

// The digitisation routes require a signed-in user. Ownership is not checked on them, so any user will do.
beforeEach(fn () => $this->actingAs(User::factory()->create(['role' => 'senior_botanist'])));

function createToggleTestJob(string $externalJobId): ExtractJob
{
    $job = ExtractJob::create([
        'external_job_id' => $externalJobId,
        'job_name' => 'Toggle Test',
        'status' => 'accepted',
        'iqc_status' => 'completed',
        'progress_step' => 'quality_check_completed',
        'ocr_status' => 'pending',
    ]);

    $storedPath = "{$externalJobId}/leaf_1.png";
    $absolutePath = app(UploadStorageService::class)->absolutePath($storedPath);

    File::ensureDirectoryExists(dirname($absolutePath));
    File::put($absolutePath, 'image-bytes');

    $job->images()->create([
        'original_filename' => 'leaf_1.png',
        'stored_path' => $storedPath,
        'iqc_status' => 'completed',
        'iqc_decision' => 'accept',
        'accepted_for_submission' => true,
    ]);

    return $job;
}

function fakeSubmitToggleServices(): void
{
    config()->set('services.ocr_pipeline.url', 'http://ocr.test');
    config()->set('services.herbascan.url', 'http://herbascan.test');
    config()->set('services.herbascan.api_key', 'test-key');
}

it('skips OCR without blocking HerbaScan when OCR is disabled', function () {
    fakeSubmitToggleServices();
    PipelineSetting::updateToggle('ocr', false);

    Http::fake([
        'http://herbascan.test/*' => Http::response(['status' => 'accepted'], 200),
    ]);

    $job = createToggleTestJob('job-toggle-ocr-off');

    $response = $this->postJson("/api/digitisation/jobs/{$job->external_job_id}/submit");

    $response->assertOk();
    expect($response->json('warnings'))->toBe([]);

    $job->refresh();
    expect($job->ocr_status)->toBe('skipped');
    expect($job->status)->toBe('accepted');

    Http::assertNotSent(fn ($request) => str_starts_with($request->url(), 'http://ocr.test/'));
    // HerbaScan's job endpoints require the bearer key; a missing header is a 401 and the job sticks on 'accepted'.
    Http::assertSent(fn ($request) => str_starts_with($request->url(), 'http://herbascan.test/')
        && $request->hasHeader('Authorization', 'Bearer test-key'));
});

it('skips HerbaScan without blocking OCR when HerbaScan is disabled', function () {
    fakeSubmitToggleServices();
    PipelineSetting::updateToggle('herbascan', false);

    Http::fake([
        'http://ocr.test/*' => Http::response(['status' => 'accepted'], 200),
    ]);

    $job = createToggleTestJob('job-toggle-herbascan-off');

    $response = $this->postJson("/api/digitisation/jobs/{$job->external_job_id}/submit");

    $response->assertOk();
    expect($response->json('warnings'))->toBe([]);

    $job->refresh();
    expect($job->status)->toBe('skipped');
    expect($job->ocr_status)->toBe('queued');

    Http::assertNotSent(fn ($request) => str_starts_with($request->url(), 'http://herbascan.test/'));
    Http::assertSent(fn ($request) => str_starts_with($request->url(), 'http://ocr.test/'));
});

it('does not reject the whole submission when only OCR is down', function () {
    fakeSubmitToggleServices();

    Http::fake([
        'http://ocr.test/*' => Http::response(['error' => 'connection refused'], 500),
        'http://herbascan.test/*' => Http::response(['status' => 'accepted'], 200),
    ]);

    $job = createToggleTestJob('job-toggle-ocr-down');

    $response = $this->postJson("/api/digitisation/jobs/{$job->external_job_id}/submit");

    $response->assertOk();
    expect($response->json('warnings'))->not->toBe([]);

    $job->refresh();
    expect($job->ocr_status)->toBe('failed');
    expect($job->status)->toBe('accepted');

    Http::assertSent(fn ($request) => str_starts_with($request->url(), 'http://herbascan.test/'));
});

it('keeps the submission working end-to-end when both OCR and HerbaScan are disabled', function () {
    fakeSubmitToggleServices();
    PipelineSetting::updateToggle('ocr', false);
    PipelineSetting::updateToggle('herbascan', false);

    Http::fake();

    $job = createToggleTestJob('job-toggle-both-off');

    $response = $this->postJson("/api/digitisation/jobs/{$job->external_job_id}/submit");

    $response->assertOk();

    $job->refresh();
    expect($job->ocr_status)->toBe('skipped');
    expect($job->status)->toBe('skipped');

    Http::assertNothingSent();
});
