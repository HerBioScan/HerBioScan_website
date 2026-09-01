<?php

use App\Models\ExtractJob;
use App\Services\ColourCorrectionService;
use App\Services\ColourCorrectionStateService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;

uses(Tests\TestCase::class, RefreshDatabase::class);

afterEach(fn() => Mockery::close());

function makeCcService(?ColourCorrectionService $cc = null): ColourCorrectionStateService
{
    $cc ??= Mockery::mock(ColourCorrectionService::class);
    return new ColourCorrectionStateService($cc);
}

describe('ColourCorrectionStateService::normalizeStatus', function () {
    it('maps running variants to running', function () {
        $svc = makeCcService();
        expect($svc->normalizeStatus('pending'))->toBe('running');
        expect($svc->normalizeStatus('queued'))->toBe('running');
        expect($svc->normalizeStatus('running'))->toBe('running');
        expect($svc->normalizeStatus('RUNNING'))->toBe('running');
    });

    it('maps completed variants to completed', function () {
        $svc = makeCcService();
        expect($svc->normalizeStatus('completed'))->toBe('completed');
        expect($svc->normalizeStatus('complete'))->toBe('completed');
        expect($svc->normalizeStatus('done'))->toBe('completed');
    });

    it('maps failed variants to failed', function () {
        $svc = makeCcService();
        expect($svc->normalizeStatus('failed'))->toBe('failed');
        expect($svc->normalizeStatus('error'))->toBe('failed');
        expect($svc->normalizeStatus('ERROR'))->toBe('failed');
    });

    it('returns null for unrecognised status', function () {
        $svc = makeCcService();
        expect($svc->normalizeStatus('mystery'))->toBeNull();
    });
});

describe('ColourCorrectionStateService::applyCallback', function () {
    it('marks the job running without touching overall job status', function () {
        $svc = makeCcService();
        $job = ExtractJob::create(['external_job_id' => 'cc-running-uuid', 'status' => 'accepted']);

        $svc->applyCallback($job, ['status' => 'running']);

        $fresh = $job->fresh();
        expect($fresh->cc_status)->toBe('running');
        expect($fresh->cc_started_at)->not->toBeNull();
        expect($fresh->status)->toBe('accepted');
    });

    it('records a failure without failing the overall job', function () {
        $svc = makeCcService();
        $job = ExtractJob::create(['external_job_id' => 'cc-failed-uuid', 'status' => 'accepted']);

        $svc->applyCallback($job, ['status' => 'failed', 'message' => 'card not detected']);

        $fresh = $job->fresh();
        expect($fresh->cc_status)->toBe('failed');
        expect($fresh->cc_failed_at)->not->toBeNull();
        expect($fresh->status)->toBe('accepted');
    });

    it('archives a corrected image to SeaweedFS and stores its storage key', function () {
        Storage::fake('s3');

        $cc = Mockery::mock(ColourCorrectionService::class);
        $cc->shouldReceive('downloadCorrectedImage')
            ->once()
            ->with('run_5/uuid_a_corrected.jpg')
            ->andReturn('corrected-image-bytes');

        $svc = makeCcService($cc);
        $job = ExtractJob::create(['external_job_id' => 'cc-completed-uuid', 'status' => 'accepted']);

        $job->images()->create(['original_filename' => 'a.jpg', 'stored_path' => 'uploads/a.jpg']);
        $job->images()->create(['original_filename' => 'b.jpg', 'stored_path' => 'uploads/b.jpg']);

        $svc->applyCallback($job, [
            'status' => 'completed',
            'summary' => ['corrected' => 1, 'skipped' => 1, 'failed' => 0, 'total' => 2],
            'images' => [
                [
                    'stored_path' => 'uploads/a.jpg',
                    'status' => 'completed',
                    'decision' => 'corrected',
                    'corrected_path' => 'run_5/uuid_a_corrected.jpg',
                    'metrics' => ['delta_e_after_mean' => 1.2],
                ],
                [
                    'stored_path' => 'uploads/b.jpg',
                    'status' => 'completed',
                    'decision' => 'skipped',
                    'reasons' => [['code' => 'card_not_detected', 'message' => 'no card']],
                ],
            ],
        ]);

        $fresh = $job->fresh();
        expect($fresh->cc_status)->toBe('completed');
        expect($fresh->corrected_images_count)->toBe(1);
        expect($fresh->skipped_images_count)->toBe(1);
        expect($fresh->failed_images_count)->toBe(0);

        $expectedKey = 'digitisation/corrected/cc-completed-uuid/uuid_a_corrected.jpg';

        $imageA = $fresh->images()->where('stored_path', 'uploads/a.jpg')->first();
        expect($imageA->cc_decision)->toBe('corrected');
        expect($imageA->corrected_path)->toBe($expectedKey);
        Storage::disk('s3')->assertExists($expectedKey);
        expect(Storage::disk('s3')->get($expectedKey))->toBe('corrected-image-bytes');

        $imageB = $fresh->images()->where('stored_path', 'uploads/b.jpg')->first();
        expect($imageB->cc_decision)->toBe('skipped');
        expect($imageB->corrected_path)->toBeNull();
    });

    it('downgrades the decision to failed when archiving to SeaweedFS fails', function () {
        Storage::fake('s3');

        $cc = Mockery::mock(ColourCorrectionService::class);
        $cc->shouldReceive('downloadCorrectedImage')
            ->once()
            ->andThrow(new \RuntimeException('CC service unreachable'));

        $svc = makeCcService($cc);
        $job = ExtractJob::create(['external_job_id' => 'cc-archive-fail-uuid', 'status' => 'accepted']);
        $job->images()->create(['original_filename' => 'a.jpg', 'stored_path' => 'uploads/a.jpg']);

        $svc->applyCallback($job, [
            'status' => 'completed',
            'images' => [
                [
                    'stored_path' => 'uploads/a.jpg',
                    'status' => 'completed',
                    'decision' => 'corrected',
                    'corrected_path' => 'run_5/uuid_a_corrected.jpg',
                ],
            ],
        ]);

        $fresh = $job->fresh();
        expect($fresh->failed_images_count)->toBe(1);
        expect($fresh->corrected_images_count)->toBe(0);

        $imageA = $fresh->images()->where('stored_path', 'uploads/a.jpg')->first();
        expect($imageA->cc_decision)->toBe('failed');
        expect($imageA->corrected_path)->toBeNull();
        expect(collect($imageA->cc_reasons)->pluck('code'))->toContain('storage_archive_failed');
    });

    it('ignores a duplicate completion callback', function () {
        $svc = makeCcService();
        $job = ExtractJob::create([
            'external_job_id' => 'cc-duplicate-uuid',
            'status' => 'accepted',
            'cc_status' => 'completed',
            'corrected_images_count' => 3,
        ]);

        $svc->applyCallback($job, ['status' => 'completed', 'images' => []]);

        expect($job->fresh()->corrected_images_count)->toBe(3);
    });
});
