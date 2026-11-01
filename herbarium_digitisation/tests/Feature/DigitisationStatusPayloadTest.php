<?php

use App\Models\ExtractJob;
use App\Models\User;

// The digitisation routes require a signed-in user. Ownership is not checked on them, so any user will do.
beforeEach(fn () => $this->actingAs(User::factory()->create(['role' => 'senior_botanist'])));

it('returns orientation metadata for each image in the status payload', function () {
    $job = ExtractJob::create([
        'external_job_id' => 'job-status-001',
        'job_name' => 'Status Payload Run',
        'status' => 'accepted',
        'iqc_status' => 'completed',
        'ocr_status' => 'pending',
        'progress_step' => 'quality_check_pass_waiting_submission',
    ]);

    $acceptedImage = $job->images()->create([
        'original_filename' => 'accepted_leaf.png',
        'stored_path' => 'job-status-001/accepted_leaf.png',
        'iqc_status' => 'completed',
        'iqc_decision' => 'accept',
        'accepted_for_submission' => true,
        'exif_orientation' => 6,
        'normalized_rotation' => 90,
    ]);

    $rejectedImage = $job->images()->create([
        'original_filename' => 'rejected_leaf.png',
        'stored_path' => 'job-status-001/rejected_leaf.png',
        'iqc_status' => 'completed',
        'iqc_decision' => 'reject',
        'accepted_for_submission' => false,
        'exif_orientation' => 1,
        'normalized_rotation' => 0,
    ]);

    $response = $this->getJson("/api/digitisation/jobs/{$job->external_job_id}/status");

    $response->assertOk()
        ->assertJsonPath('images.0.image_id', $acceptedImage->image_id)
        ->assertJsonPath('images.0.exif_orientation', 6)
        ->assertJsonPath('images.0.normalized_rotation', 90)
        ->assertJsonPath('images.1.image_id', $rejectedImage->image_id)
        ->assertJsonPath('images.1.exif_orientation', 1)
        ->assertJsonPath('images.1.normalized_rotation', 0);
});

it('returns orientation metadata for accepted images in ocr results payload', function () {
    $job = ExtractJob::create([
        'external_job_id' => 'job-ocr-results-001',
        'job_name' => 'OCR Payload Run',
        'status' => 'running',
        'iqc_status' => 'completed',
        'ocr_status' => 'queued',
        'progress_step' => 'quality_check_pass_dual_submitted',
        'ocr_progress_step' => 'ocr_queued',
    ]);

    $acceptedImage = $job->images()->create([
        'original_filename' => 'accepted_leaf.png',
        'stored_path' => 'job-ocr-results-001/accepted_leaf.png',
        'iqc_status' => 'completed',
        'iqc_decision' => 'accept',
        'accepted_for_submission' => true,
        'exif_orientation' => 8,
        'normalized_rotation' => 270,
        'ocr_status' => 'queued',
    ]);

    $job->images()->create([
        'original_filename' => 'rejected_leaf.png',
        'stored_path' => 'job-ocr-results-001/rejected_leaf.png',
        'iqc_status' => 'completed',
        'iqc_decision' => 'reject',
        'accepted_for_submission' => false,
        'exif_orientation' => 1,
        'normalized_rotation' => 0,
        'ocr_status' => 'pending',
    ]);

    $response = $this->getJson("/api/digitisation/jobs/{$job->external_job_id}/ocr-results");

    $response->assertOk()
        ->assertJsonCount(1, 'images')
        ->assertJsonPath('images.0.image_id', $acceptedImage->image_id)
        ->assertJsonPath('images.0.exif_orientation', 8)
        ->assertJsonPath('images.0.normalized_rotation', 270);
});
