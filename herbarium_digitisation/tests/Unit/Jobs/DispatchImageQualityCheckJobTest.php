<?php

use App\Jobs\DispatchImageQualityCheckJob;
use App\Services\ImageQualityCheckService;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(Tests\TestCase::class, RefreshDatabase::class);

afterEach(fn() => Mockery::close());

describe('DispatchImageQualityCheckJob', function () {
    it('can be instantiated with a job id', function () {
        $job = new DispatchImageQualityCheckJob(42);
        expect($job)->toBeInstanceOf(DispatchImageQualityCheckJob::class);
    });

    it('has tries set to 3', function () {
        $job = new DispatchImageQualityCheckJob(1);
        expect($job->tries)->toBe(3);
    });

    it('has backoff set to 30', function () {
        $job = new DispatchImageQualityCheckJob(1);
        expect($job->backoff)->toBe(30);
    });

    it('handle skips gracefully when ExtractJob not found', function () {
        $iqc = Mockery::mock(ImageQualityCheckService::class);
        $iqc->shouldNotReceive('submitStoredImages');

        // Empty DB — find(999999) returns null naturally; handle() returns early
        $queueJob = new DispatchImageQualityCheckJob(999999);
        $queueJob->handle($iqc);

        expect(true)->toBeTrue();
    });
});
