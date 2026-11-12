<?php

use App\Jobs\IngestSegmentationComponentsJob;
use App\Jobs\PersistSegmentedArtifactsJob;
use App\Models\ExtractJob;
use App\Services\ComponentIngestService;
use App\Services\DigitisationOutputArtifactService;

// Both jobs run after the Herbascan completion callback; a silent failure here loses segmentation data.

function queuedJob(): ExtractJob
{
    return ExtractJob::create([
        'external_job_id' => 'queue-job-001',
        'job_name' => 'Queue Run',
        'status' => 'completed',
    ]);
}

afterEach(fn () => Mockery::close());

describe('PersistSegmentedArtifactsJob', function () {
    it('hands the callback artifacts to the artifact service for the right job', function () {
        $job = queuedJob();
        $artifacts = [['path' => 'a.jpg'], ['path' => 'b.jpg']];

        $service = Mockery::mock(DigitisationOutputArtifactService::class);
        $service->shouldReceive('persistSegmentedImagesFromCallback')
            ->once()
            ->withArgs(fn (ExtractJob $j, array $a) => $j->is($job) && $a === $artifacts)
            ->andReturn(['stored' => 2, 'failed' => 0, 'skipped' => 0]);

        (new PersistSegmentedArtifactsJob($job->getKey(), $artifacts))->handle($service);
    });

    it('does nothing when the job was deleted before the queue ran', function () {
        $service = Mockery::mock(DigitisationOutputArtifactService::class);
        $service->shouldNotReceive('persistSegmentedImagesFromCallback');

        (new PersistSegmentedArtifactsJob(999999, [['path' => 'a.jpg']]))->handle($service);
    });

    it('retries three times with a backoff and tolerates a missing job in failed()', function () {
        $queued = new PersistSegmentedArtifactsJob(999999, []);

        expect($queued->tries)->toBe(3)->and($queued->backoff)->toBe(30);
        $queued->failed(new RuntimeException('boom'));
        $queued->failed(null);
    });
});

describe('IngestSegmentationComponentsJob', function () {
    it('ingests the component files it was given', function () {
        $job = queuedJob();
        $files = ['Data/Components/sheet.json'];

        $service = Mockery::mock(ComponentIngestService::class);
        $service->shouldReceive('ingest')
            ->once()
            ->withArgs(fn (ExtractJob $j, array $f) => $j->is($job) && $f === $files)
            ->andReturn(['images' => 1, 'components' => 4, 'skipped' => 0, 'failed' => 0]);

        (new IngestSegmentationComponentsJob($job->getKey(), $files))->handle($service);
    });

    it('throws when any file failed so the queue retries just those', function () {
        $job = queuedJob();

        $service = Mockery::mock(ComponentIngestService::class);
        $service->shouldReceive('ingest')->once()
            ->andReturn(['images' => 1, 'components' => 4, 'skipped' => 0, 'failed' => 2]);

        expect(fn () => (new IngestSegmentationComponentsJob($job->getKey(), ['x.json']))->handle($service))
            ->toThrow(RuntimeException::class, 'failed for 2 file(s) of job queue-job-001');
    });

    it('does not throw for skipped sheets (already imported is not a failure)', function () {
        $job = queuedJob();

        $service = Mockery::mock(ComponentIngestService::class);
        $service->shouldReceive('ingest')->once()
            ->andReturn(['images' => 0, 'components' => 0, 'skipped' => 3, 'failed' => 0]);

        (new IngestSegmentationComponentsJob($job->getKey(), ['x.json']))->handle($service);
    });

    it('does nothing when the job no longer exists', function () {
        $service = Mockery::mock(ComponentIngestService::class);
        $service->shouldNotReceive('ingest');

        (new IngestSegmentationComponentsJob(999999, ['x.json']))->handle($service);
    });
});
