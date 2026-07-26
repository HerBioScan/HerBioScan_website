<?php

use App\Jobs\DispatchImageQualityCheckJob;
use App\Models\ExtractJob;
use Illuminate\Support\Facades\Queue;

it('starts quality check for a job awaiting start', function () {
    Queue::fake();

    $job = ExtractJob::create([
        'external_job_id' => 'job-awaiting-start-001',
        'job_name' => 'Phone Batch',
        'status' => 'pending',
        'iqc_status' => 'pending',
        'progress_step' => 'awaiting_start',
    ]);

    $response = $this->postJson("/api/digitisation/jobs/{$job->external_job_id}/start");

    $response->assertOk()->assertJsonPath('job_id', $job->external_job_id);

    $job->refresh();
    expect($job->iqc_status)->toBe('queued');
    expect($job->progress_step)->toBe('quality_check_queued');

    Queue::assertPushedOn('iqc', DispatchImageQualityCheckJob::class);
    Queue::assertPushed(DispatchImageQualityCheckJob::class, 1);
});

it('rejects starting a job that is not awaiting start', function () {
    Queue::fake();

    $job = ExtractJob::create([
        'external_job_id' => 'job-already-queued-001',
        'job_name' => 'Desktop Batch',
        'status' => 'pending',
        'iqc_status' => 'queued',
        'progress_step' => 'quality_check_queued',
    ]);

    $response = $this->postJson("/api/digitisation/jobs/{$job->external_job_id}/start");

    $response->assertStatus(422);

    Queue::assertNotPushed(DispatchImageQualityCheckJob::class);
});

it('returns 404 for a missing job', function () {
    $response = $this->postJson('/api/digitisation/jobs/does-not-exist/start');

    $response->assertStatus(404);
});
