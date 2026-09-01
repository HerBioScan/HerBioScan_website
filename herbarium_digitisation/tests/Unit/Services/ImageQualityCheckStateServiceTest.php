<?php

use App\Services\DigitisationIngestionService;
use App\Services\ImageQualityCheckStateService;
use App\Services\UploadStorageService;

uses(Tests\TestCase::class);

afterEach(fn() => Mockery::close());

function makeIqcService(): ImageQualityCheckStateService
{
    $storage = Mockery::mock(UploadStorageService::class);
    $ingestion = Mockery::mock(DigitisationIngestionService::class);
    $ingestion->shouldIgnoreMissing();
    return new ImageQualityCheckStateService($storage, $ingestion);
}

describe('ImageQualityCheckStateService::normalizeStatus', function () {
    it('maps running variants to running', function () {
        $svc = makeIqcService();
        expect($svc->normalizeStatus('pending'))->toBe('running');
        expect($svc->normalizeStatus('queued'))->toBe('running');
        expect($svc->normalizeStatus('running'))->toBe('running');
        expect($svc->normalizeStatus('RUNNING'))->toBe('running');
    });

    it('maps completed variants to completed', function () {
        $svc = makeIqcService();
        expect($svc->normalizeStatus('completed'))->toBe('completed');
        expect($svc->normalizeStatus('complete'))->toBe('completed');
        expect($svc->normalizeStatus('done'))->toBe('completed');
    });

    it('maps failed variants to failed', function () {
        $svc = makeIqcService();
        expect($svc->normalizeStatus('failed'))->toBe('failed');
        expect($svc->normalizeStatus('error'))->toBe('failed');
        expect($svc->normalizeStatus('ERROR'))->toBe('failed');
    });

    it('returns null for unrecognised status', function () {
        $svc = makeIqcService();
        expect($svc->normalizeStatus('mystery'))->toBeNull();
    });
});
