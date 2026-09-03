<?php

use App\Jobs\DispatchColourCorrectionJob;
use App\Jobs\DispatchImageQualityCheckJob;
use App\Models\ExtractJob;
use App\Models\PipelineSetting;
use App\Models\User;
use App\Services\DigitisationIngestionService;
use App\Services\DigitisationJobStateService;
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

    return new DigitisationIngestionService(new UploadStorageService(), new DigitisationJobStateService());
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

it('auto-accepts images and hands off to colour correction when IQC is disabled', function () {
    Queue::fake();
    PipelineSetting::updateToggle('iqc', false);

    $svc = makeIngestionService();
    $job = $svc->createJob('Batch', [], 'tesseract', null);

    $svc->ingestFilesIntoJob($job, [
        UploadedFile::fake()->image('a.jpg'),
        UploadedFile::fake()->image('b.jpg'),
    ]);

    Queue::assertNotPushed(DispatchImageQualityCheckJob::class);

    $job->refresh();
    expect($job->iqc_status)->toBe('completed');
    expect($job->status)->toBe('accepted');
    expect($job->accepted_images_count)->toBe(2);
    expect($job->rejected_images_count)->toBe(0);

    $job->images->each(function ($image) {
        expect($image->iqc_status)->toBe('completed');
        expect($image->iqc_decision)->toBe('accept');
        expect($image->accepted_for_submission)->toBeTrue();
    });

    Queue::assertPushedOn('cc', DispatchColourCorrectionJob::class);
});

it('skips colour correction dispatch without touching IQC when CC is disabled', function () {
    Queue::fake();
    PipelineSetting::updateToggle('cc', false);

    $svc = makeIngestionService();
    $job = $svc->createJob('Batch', [], 'tesseract', null);

    $svc->ingestFilesIntoJob($job, [
        UploadedFile::fake()->image('a.jpg'),
    ]);

    Queue::assertPushedOn('iqc', DispatchImageQualityCheckJob::class);

    $svc->dispatchColourCorrection($job->refresh());

    Queue::assertNotPushed(DispatchColourCorrectionJob::class);
    expect($job->refresh()->cc_status)->toBe('skipped');
    expect($job->images()->pluck('cc_status')->unique()->all())->toBe(['skipped']);
});

it('keeps the flow working end-to-end when both IQC and CC are disabled', function () {
    Queue::fake();
    PipelineSetting::updateToggle('iqc', false);
    PipelineSetting::updateToggle('cc', false);

    $svc = makeIngestionService();
    $job = $svc->createJob('Batch', [], 'tesseract', null);

    $svc->ingestFilesIntoJob($job, [
        UploadedFile::fake()->image('a.jpg'),
    ]);

    Queue::assertNotPushed(DispatchImageQualityCheckJob::class);
    Queue::assertNotPushed(DispatchColourCorrectionJob::class);

    $job->refresh();
    expect($job->iqc_status)->toBe('completed');
    expect($job->cc_status)->toBe('skipped');
});
