<?php

use App\Jobs\DispatchImageQualityCheckJob;
use App\Models\ExtractJob;
use App\Models\User;
use App\Services\DigitisationIngestionService;
use App\Services\UploadStorageService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Queue;

uses(Tests\TestCase::class, RefreshDatabase::class);

function makeIngestionService(): DigitisationIngestionService
{
    $tmpDir = sys_get_temp_dir() . '/dis_test_' . uniqid();
    mkdir($tmpDir, 0777, true);
    Config::set('services.image_quality_check.uploads_dir', $tmpDir);

    return new DigitisationIngestionService(new UploadStorageService());
}

it('creates a job with a null user_id for the desktop (guest) path', function () {
    $svc = makeIngestionService();

    $job = $svc->createJob('Desktop Run', [], 'tesseract', null);

    expect($job->user_id)->toBeNull();
    expect($job->job_name)->toBe('Desktop Run');
    expect($job->status)->toBe('pending');
    expect($job->ocr_engine)->toBe('tesseract');
});

it('creates a job stamped with the owning user for the phone path', function () {
    $svc = makeIngestionService();
    $user = User::factory()->create();

    $job = $svc->createJob('Phone Run', [], 'tesseract', $user->getAuthIdentifier());

    expect($job->user_id)->toBe($user->getAuthIdentifier());
});

it('stores files, creates image rows, and dispatches the IQC job', function () {
    Queue::fake();

    $svc = makeIngestionService();
    $job = $svc->createJob('Batch', [], 'tesseract', null);

    $svc->ingestFilesIntoJob($job, [
        UploadedFile::fake()->image('a.jpg'),
        UploadedFile::fake()->image('b.jpg'),
    ]);

    expect($job->images()->count())->toBe(2);
    expect($job->refresh()->iqc_status)->toBe('queued');
    expect($job->progress_step)->toBe('quality_check_queued');

    Queue::assertPushedOn('iqc', DispatchImageQualityCheckJob::class);
    Queue::assertPushed(DispatchImageQualityCheckJob::class, 1);
});

it('stores files without dispatching when autoStart is false', function () {
    Queue::fake();

    $svc = makeIngestionService();
    $job = $svc->createJob('Batch', [], 'tesseract', null);

    $svc->ingestFilesIntoJob($job, [
        UploadedFile::fake()->image('a.jpg'),
    ], autoStart: false);

    expect($job->images()->count())->toBe(1);
    expect($job->refresh()->iqc_status)->toBe('pending');
    expect($job->progress_step)->toBe('awaiting_start');

    Queue::assertNotPushed(DispatchImageQualityCheckJob::class);
});

it('startQualityCheck dispatches the IQC job and updates progress', function () {
    Queue::fake();

    $svc = makeIngestionService();
    $job = $svc->createJob('Batch', [], 'tesseract', null);
    $job->update(['progress_step' => 'awaiting_start']);

    $svc->startQualityCheck($job);

    expect($job->refresh()->iqc_status)->toBe('queued');
    expect($job->progress_step)->toBe('quality_check_queued');

    Queue::assertPushedOn('iqc', DispatchImageQualityCheckJob::class);
    Queue::assertPushed(DispatchImageQualityCheckJob::class, 1);
});
