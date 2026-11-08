<?php

use App\Models\ExtractJob;
use App\Models\User;

// The digitisation routes require a signed-in user. Ownership is not checked on them, so any user will do.
beforeEach(fn () => $this->actingAs(User::factory()->create(['role' => 'senior_botanist'])));

it('returns jobs awaiting review as well as submitted jobs', function () {
    $waitingForSubmission = ExtractJob::create([
        'external_job_id' => 'job-waiting-submission',
        'job_name' => 'Waiting Submission',
        'status' => 'accepted',
        'iqc_status' => 'completed',
        'ocr_status' => 'pending',
        'progress_step' => 'quality_check_pass_waiting_submission',
    ]);

    $submitted = ExtractJob::create([
        'external_job_id' => 'job-submitted',
        'job_name' => 'Submitted',
        'status' => 'accepted',
        'iqc_status' => 'completed',
        'ocr_status' => 'queued',
        'ocr_progress_step' => 'ocr_queued',
        'progress_step' => 'quality_check_pass_dual_submitted',
    ]);

    $submitFailed = ExtractJob::create([
        'external_job_id' => 'job-submit-failed',
        'job_name' => 'Submit Failed',
        'status' => 'accepted',
        'iqc_status' => 'completed',
        'ocr_status' => 'failed',
        'ocr_progress_step' => 'ocr_submission_failed',
        'progress_step' => 'quality_check_pass_waiting_submission',
    ]);

    $response = $this->getJson('/api/digitisation/jobs?per_page=24');

    $response->assertOk();

    $returnedJobIds = collect($response->json('data'))->pluck('job_id')->all();

    expect($returnedJobIds)->toContain($submitted->external_job_id);
    expect($returnedJobIds)->toContain($submitFailed->external_job_id);
    expect($returnedJobIds)->toContain($waitingForSubmission->external_job_id);
});

it('excludes jobs still pending quality check with no progress at all', function () {
    $freshUpload = ExtractJob::create([
        'external_job_id' => 'job-fresh-upload',
        'job_name' => 'Fresh Upload',
        'status' => 'pending',
        'iqc_status' => 'pending',
        'progress_step' => 'upload_received',
    ]);

    $response = $this->getJson('/api/digitisation/jobs?per_page=24');

    $response->assertOk();

    $returnedJobIds = collect($response->json('data'))->pluck('job_id')->all();
    expect($returnedJobIds)->not->toContain($freshUpload->external_job_id);
});

it('returns the user rotation as the job card preview rotation, without adding the EXIF one', function () {
    $job = ExtractJob::create([
        'external_job_id' => 'job-preview-rotation-001',
        'job_name' => 'Preview Rotation Job',
        'status' => 'accepted',
        'iqc_status' => 'completed',
        'ocr_status' => 'queued',
        'ocr_progress_step' => 'ocr_queued',
        'progress_step' => 'quality_check_pass_dual_submitted',
    ]);

    $image = $job->images()->create([
        'original_filename' => 'rotated_leaf.png',
        'stored_path' => 'job-preview-rotation-001/rotated_leaf.png',
        'iqc_status' => 'completed',
        'iqc_decision' => 'accept',
        'accepted_for_submission' => true,
        'normalized_rotation' => 270,
        'manual_rotation' => 90,
    ]);

    $response = $this->getJson('/api/digitisation/jobs?per_page=24');

    $response->assertOk()
        ->assertJsonFragment([
            'job_id' => $job->external_job_id,
            'preview_rotation' => 90,
        ]);

    $expectedPreviewUrl = route('digitisation.jobs.images.preview', [
        'externalJobId' => $job->external_job_id,
        'imageId' => $image->image_id,
    ]);

    $jobRow = collect($response->json('data'))
        ->firstWhere('job_id', $job->external_job_id);

    expect($jobRow)->not->toBeNull();
    expect($jobRow['preview_url'] ?? null)->toBe($expectedPreviewUrl);
});
