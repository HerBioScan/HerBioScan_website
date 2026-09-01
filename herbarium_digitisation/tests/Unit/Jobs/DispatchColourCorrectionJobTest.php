<?php

use App\Jobs\DispatchColourCorrectionJob;
use App\Models\ExtractJob;
use App\Services\ColourCorrectionService;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(Tests\TestCase::class, RefreshDatabase::class);

afterEach(fn() => Mockery::close());

describe('DispatchColourCorrectionJob', function () {
    it('can be instantiated with a job id', function () {
        $job = new DispatchColourCorrectionJob(42);
        expect($job)->toBeInstanceOf(DispatchColourCorrectionJob::class);
    });

    it('has tries set to 3', function () {
        $job = new DispatchColourCorrectionJob(1);
        expect($job->tries)->toBe(3);
    });

    it('has backoff set to 30', function () {
        $job = new DispatchColourCorrectionJob(1);
        expect($job->backoff)->toBe(30);
    });

    it('handle skips gracefully when ExtractJob not found', function () {
        $cc = Mockery::mock(ColourCorrectionService::class);
        $cc->shouldNotReceive('submitStoredImages');

        // Empty DB — find(999999) returns null naturally; handle() returns early
        $queueJob = new DispatchColourCorrectionJob(999999);
        $queueJob->handle($cc);

        expect(true)->toBeTrue();
    });

    it('marks the job cc_status skipped when there are no accepted images', function () {
        $cc = Mockery::mock(ColourCorrectionService::class);
        $cc->shouldNotReceive('submitStoredImages');

        $job = ExtractJob::create([
            'external_job_id' => 'cc-no-images-uuid',
            'status' => 'accepted',
        ]);

        $job->images()->create([
            'original_filename' => 'rejected.jpg',
            'stored_path' => 'uploads/rejected.jpg',
            'accepted_for_submission' => false,
        ]);

        $queueJob = new DispatchColourCorrectionJob($job->getKey());
        $queueJob->handle($cc);

        expect($job->fresh()->cc_status)->toBe('skipped');
    });

    it('dispatches only effectively-accepted images to the CC service', function () {
        $job = ExtractJob::create([
            'external_job_id' => 'cc-accepted-images-uuid',
            'status' => 'accepted',
        ]);

        $job->images()->create([
            'original_filename' => 'accepted.jpg',
            'stored_path' => 'uploads/accepted.jpg',
            'accepted_for_submission' => true,
        ]);

        $job->images()->create([
            'original_filename' => 'rejected.jpg',
            'stored_path' => 'uploads/rejected.jpg',
            'accepted_for_submission' => false,
        ]);

        $cc = Mockery::mock(ColourCorrectionService::class);
        $cc->shouldReceive('submitStoredImages')
            ->once()
            ->with('cc-accepted-images-uuid', Mockery::on(function (array $images) {
                return count($images) === 1 && $images[0]['stored_path'] === 'uploads/accepted.jpg';
            }))
            ->andReturn(['status' => 'accepted', 'queued_images' => 1]);

        $queueJob = new DispatchColourCorrectionJob($job->getKey());
        $queueJob->handle($cc);

        expect($job->fresh()->cc_status)->toBe('running');
    });

    it('failed() marks the job cc_status failed without touching overall job status', function () {
        $job = ExtractJob::create([
            'external_job_id' => 'cc-failed-uuid',
            'status' => 'accepted',
        ]);

        $queueJob = new DispatchColourCorrectionJob($job->getKey());
        $queueJob->failed(new \RuntimeException('boom'));

        $fresh = $job->fresh();
        expect($fresh->cc_status)->toBe('failed');
        expect($fresh->cc_failed_at)->not->toBeNull();
        expect($fresh->status)->toBe('accepted');
    });
});
