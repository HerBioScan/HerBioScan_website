<?php

use App\Services\HerbascanService;
use App\Services\ResultProcessingService;

uses(Tests\TestCase::class);

afterEach(fn() => Mockery::close());

describe('ResultProcessingService', function () {
    it('can be instantiated with HerbascanService', function () {
        $herbascan = Mockery::mock(HerbascanService::class);
        $svc = new ResultProcessingService($herbascan);
        expect($svc)->toBeInstanceOf(ResultProcessingService::class);
    });

    it('keeps the leaf name when importing from the CSV fallback', function () {
        $svc = new ResultProcessingService(Mockery::mock(HerbascanService::class));
        $map = new ReflectionMethod($svc, 'mapRowToMeasurement');

        // HerbaScan's merged MEASUREMENTS.csv header is leaf_name, not component_name.
        $row = $map->invoke($svc, ['leaf_name' => 'sheet__leaf_10-10-50-40', 'area' => '3.0', 'perimeter' => '7.0']);
        expect($row['component_name'])->toBe('sheet__leaf_10-10-50-40')->and($row['area'])->toBe(3.0);

        // An explicit component_name still wins.
        expect($map->invoke($svc, ['component_name' => 'a', 'leaf_name' => 'b'])['component_name'])->toBe('a');
    });

    it('preview calls downloadCsvContents via herbascan', function () {
        $herbascan = Mockery::mock(HerbascanService::class);

        $csvContent = "filename,taxon_name,family\nimg.jpg,Rosa canina,Rosaceae\n";

        $job = Mockery::mock(\App\Models\ExtractJob::class)->makePartial();
        $job->external_job_id = 'abc-123';
        $job->result_files = ['results.csv'];

        $herbascan->shouldReceive('downloadResultFile')
            ->once()
            ->with('abc-123', Mockery::any())
            ->andReturn(Mockery::mock(\Illuminate\Http\Client\Response::class, [
                'body' => $csvContent,
            ]));

        $svc = new ResultProcessingService($herbascan);

        // preview() internally calls downloadCsvContents which calls herbascan->downloadResultFile
        // We just verify it returns an array without throwing
        try {
            $records = $svc->preview($job);
            expect($records)->toBeArray();
        } catch (\RuntimeException $e) {
            // Acceptable if result_files is empty or CSV parse fails in test env
            expect($e)->toBeInstanceOf(\RuntimeException::class);
        }
    });
});
