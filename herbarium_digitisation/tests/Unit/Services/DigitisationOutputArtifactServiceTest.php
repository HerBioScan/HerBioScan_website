<?php

use App\Services\DigitisationOutputArtifactService;
use App\Services\HerbascanService;
use Illuminate\Support\Facades\Config;

uses(Tests\TestCase::class);

afterEach(fn() => Mockery::close());

describe('DigitisationOutputArtifactService', function () {
    it('can be instantiated with HerbascanService', function () {
        $herbascan = Mockery::mock(HerbascanService::class);
        Config::set('services.digitisation_outputs.disk', 'local');
        Config::set('services.digitisation_outputs.base_prefix', 'digitisation-outputs');

        $svc = new DigitisationOutputArtifactService($herbascan);
        expect($svc)->toBeInstanceOf(DigitisationOutputArtifactService::class);
    });

    it('persistSegmentedImagesFromCallback returns summary array with stored/failed/skipped keys', function () {
        $herbascan = Mockery::mock(HerbascanService::class);
        Config::set('services.digitisation_outputs.disk', 'local');
        Config::set('services.digitisation_outputs.base_prefix', 'digitisation-outputs');

        $svc = new DigitisationOutputArtifactService($herbascan);

        $job = Mockery::mock(\App\Models\ExtractJob::class)->makePartial();
        $job->external_job_id = 'job-uuid';

        // No artifacts => empty summary
        $summary = $svc->persistSegmentedImagesFromCallback($job, []);

        expect($summary)->toHaveKeys(['stored', 'failed', 'skipped']);
        expect($summary['stored'])->toBe(0);
        expect($summary['failed'])->toBe(0);
        expect($summary['skipped'])->toBe(0);
    });
});
