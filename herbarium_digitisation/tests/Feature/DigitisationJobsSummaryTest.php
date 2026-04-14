<?php

use App\Models\ExtractJob;

it('returns only jobs that were submitted to downstream services', function () {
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
    expect($returnedJobIds)->not->toContain($waitingForSubmission->external_job_id);
});
