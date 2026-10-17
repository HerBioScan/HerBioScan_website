<?php

use App\Services\HerbascanService;
use App\Services\UploadStorageService;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;

uses(Tests\TestCase::class);

afterEach(fn() => Mockery::close());

describe('HerbascanService', function () {
    it('can be instantiated', function () {
        $storage = Mockery::mock(UploadStorageService::class);
        Config::set('services.herbascan.url', 'http://herbascan-service');
        $svc = new HerbascanService($storage);
        expect($svc)->toBeInstanceOf(HerbascanService::class);
    });

    it('submitStoredImages throws RuntimeException on HTTP failure', function () {
        $storage = Mockery::mock(UploadStorageService::class);
        $tmpFile = tempnam(sys_get_temp_dir(), 'herbascantest_');
        file_put_contents($tmpFile, 'fake-image-data');

        $storage->shouldReceive('absolutePath')->andReturn($tmpFile);

        Config::set('services.herbascan.url', 'http://herbascan-service');

        Http::fake([
            'http://herbascan-service/*' => Http::response(['error' => 'server error'], 500),
        ]);

        $svc = new HerbascanService($storage);

        expect(fn() => $svc->submitStoredImages(
            'job-uuid',
            'Test Run',
            [['stored_path' => 'some/path.jpg', 'original_filename' => 'path.jpg']],
        ))->toThrow(\RuntimeException::class);

        unlink($tmpFile);
    });

    it('downloadResultFile throws RuntimeException on HTTP failure', function () {
        $storage = Mockery::mock(UploadStorageService::class);
        Config::set('services.herbascan.url', 'http://herbascan-service');

        Http::fake([
            'http://herbascan-service/*' => Http::response([], 404),
        ]);

        $svc = new HerbascanService($storage);

        expect(fn() => $svc->downloadResultFile('job-uuid', 'results.csv'))
            ->toThrow(\RuntimeException::class);
    });

    it('always submits the original upload, never a corrected copy', function () {
        $storage = Mockery::mock(UploadStorageService::class);
        $tmpFile = tempnam(sys_get_temp_dir(), 'herbascantest_');
        file_put_contents($tmpFile, 'original-bytes');

        $storage->shouldReceive('absolutePath')
            ->with('some/path.jpg')
            ->andReturn($tmpFile);

        Config::set('services.herbascan.url', 'http://herbascan-service');
        Http::fake(['http://herbascan-service/*' => Http::response(['status' => 'accepted'], 200)]);

        $svc = new HerbascanService($storage);

        $svc->submitStoredImages('job-uuid', 'Test Run', [[
            'stored_path' => 'some/path.jpg',
            'original_filename' => 'a.jpg',
        ]]);

        Http::assertSent(function ($request) {
            return str_contains($request->body(), 'original-bytes');
        });

        unlink($tmpFile);
    });
});
