<?php

use App\Models\ExtractJob;
use Illuminate\Support\Facades\Storage;
use App\Models\User;

// The digitisation routes require a signed-in user. Ownership is not checked on them, so any user will do.
beforeEach(fn () => $this->actingAs(User::factory()->create(['role' => 'senior_botanist'])));

it('streams the colour-corrected image when CC archived one', function () {
    Storage::fake('s3');

    $job = ExtractJob::create([
        'external_job_id' => 'job-cc-preview-001',
        'job_name' => 'CC Preview Run',
        'status' => 'running',
    ]);

    $correctedKey = 'digitisation/corrected/job-cc-preview-001/leaf_corrected.jpg';
    Storage::disk('s3')->put($correctedKey, 'fake-corrected-bytes');

    $image = $job->images()->create([
        'original_filename' => 'leaf.jpg',
        'stored_path' => 'job-cc-preview-001/leaf.jpg',
        'cc_status' => 'completed',
        'cc_decision' => 'corrected',
        'corrected_path' => $correctedKey,
    ]);

    $response = $this->get("/api/digitisation/jobs/{$job->external_job_id}/images/{$image->image_id}/corrected-preview");

    $response->assertOk();
    expect($response->streamedContent())->toBe('fake-corrected-bytes');
});

it('404s the corrected preview when CC did not correct the image', function () {
    Storage::fake('s3');

    $job = ExtractJob::create([
        'external_job_id' => 'job-cc-preview-002',
        'job_name' => 'CC Preview Skipped Run',
        'status' => 'running',
    ]);

    $image = $job->images()->create([
        'original_filename' => 'leaf.jpg',
        'stored_path' => 'job-cc-preview-002/leaf.jpg',
        'cc_status' => 'completed',
        'cc_decision' => 'skipped',
        'corrected_path' => null,
    ]);

    $response = $this->getJson("/api/digitisation/jobs/{$job->external_job_id}/images/{$image->image_id}/corrected-preview");

    $response->assertNotFound();
});
