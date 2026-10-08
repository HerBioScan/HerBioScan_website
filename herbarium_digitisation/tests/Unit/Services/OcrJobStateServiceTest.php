<?php

use App\Models\ExtractJob;
use App\Services\GeonamePlaceLookupService;
use App\Services\OcrJobStateService;

uses(Tests\TestCase::class);

function makeOcrJobStateService(): OcrJobStateService
{
    return new OcrJobStateService(new GeonamePlaceLookupService());
}

afterEach(fn() => Mockery::close());

function makeOcrJob(array $attrs = []): ExtractJob
{
    $job = new class extends ExtractJob {
        protected $casts = [
            'result_files'     => 'array',
            'config_overrides' => 'array',
            'callback_payload' => 'array',
        ];

        public function update(array $attributes = [], array $options = []): bool
        {
            foreach ($attributes as $k => $v) {
                $this->$k = $v;
            }
            return true;
        }
    };
    foreach ($attrs as $k => $v) {
        $job->$k = $v;
    }
    return $job;
}

describe('OcrJobStateService::normalizeStatus', function () {
    $svc = makeOcrJobStateService();

    it('maps running variants to running', function () use ($svc) {
        expect($svc->normalizeStatus('pending'))->toBe('running');
        expect($svc->normalizeStatus('queued'))->toBe('running');
        expect($svc->normalizeStatus('running'))->toBe('running');
        expect($svc->normalizeStatus('RUNNING'))->toBe('running');
    });

    it('maps completed variants to completed', function () use ($svc) {
        expect($svc->normalizeStatus('completed'))->toBe('completed');
        expect($svc->normalizeStatus('complete'))->toBe('completed');
        expect($svc->normalizeStatus('done'))->toBe('completed');
    });

    it('maps failed variants to failed', function () use ($svc) {
        expect($svc->normalizeStatus('failed'))->toBe('failed');
        expect($svc->normalizeStatus('error'))->toBe('failed');
        expect($svc->normalizeStatus('ERROR'))->toBe('failed');
    });

    it('returns null for unknown status', function () use ($svc) {
        expect($svc->normalizeStatus('unknown_status'))->toBeNull();
    });
});

describe('OcrJobStateService::applyCallback', function () {
    it('skips update when status is unknown', function () {
        $svc = makeOcrJobStateService();
        $job = makeOcrJob(['ocr_status' => 'running']);
        $svc->applyCallback($job, ['status' => 'bogus']);
        expect($job->ocr_status)->toBe('running');
    });

    it('sets ocr_status to running on running callback', function () {
        $svc = makeOcrJobStateService();
        $job = makeOcrJob(['ocr_status' => null]);
        $svc->applyCallback($job, ['status' => 'running', 'progress_step' => 'ocr_step_1']);
        expect($job->ocr_status)->toBe('running');
    });

    it('sets ocr_status to completed on completion callback', function () {
        $svc = makeOcrJobStateService();
        $job = makeOcrJob(['ocr_status' => 'running']);
        $svc->applyCallback($job, ['status' => 'completed']);
        expect($job->ocr_status)->toBe('completed');
    });

    it('sets ocr_status to failed on error callback', function () {
        $svc = makeOcrJobStateService();
        $job = makeOcrJob(['ocr_status' => 'running']);
        $svc->applyCallback($job, ['status' => 'error', 'error_message' => 'OCR exploded']);
        expect($job->ocr_status)->toBe('failed');
    });
});
