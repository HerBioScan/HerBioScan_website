<?php

use App\Services\HerbascanService;
use App\Services\UploadStorageService;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;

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

    it('submits the corrected copy from SeaweedFS instead of the original when available', function () {
        Storage::fake('s3');
        Storage::disk('s3')->put('digitisation/corrected/job-uuid/a_corrected.jpg', 'corrected-bytes');

        $storage = Mockery::mock(UploadStorageService::class);
        $storage->shouldNotReceive('absolutePath');

        Config::set('services.herbascan.url', 'http://herbascan-service');
        Http::fake(['http://herbascan-service/*' => Http::response(['status' => 'accepted'], 200)]);

        $svc = new HerbascanService($storage);

        $svc->submitStoredImages('job-uuid', 'Test Run', [[
            'stored_path' => 'some/path.jpg',
            'original_filename' => 'a.jpg',
            'corrected_storage_path' => 'digitisation/corrected/job-uuid/a_corrected.jpg',
        ]]);

        Http::assertSent(function ($request) {
            return str_contains($request->body(), 'corrected-bytes');
        });
    });

    it('sends the detection_review flag and filename -> image id map only when review is enabled', function () {
        Storage::fake('s3');
        Storage::disk('s3')->put('c/a.jpg', 'bytes');

        $storage = Mockery::mock(UploadStorageService::class);
        Config::set('services.herbascan.url', 'http://herbascan-service');
        Http::fake(['http://herbascan-service/*' => Http::response(['status' => 'accepted'], 200)]);

        $images = [[
            'image_id' => 42,
            'stored_path' => 'some/path.jpg',
            'original_filename' => 'a.jpg',
            'corrected_storage_path' => 'c/a.jpg',
        ]];

        Config::set('services.herbascan.detection_review', false);
        (new HerbascanService($storage))->submitStoredImages('job-uuid', 'Run', $images);
        Http::assertSent(fn($request) => !str_contains($request->body(), 'detection_review'));

        Config::set('services.herbascan.detection_review', true);
        (new HerbascanService($storage))->submitStoredImages('job-uuid', 'Run', $images);
        Http::assertSent(fn($request) => str_contains($request->body(), 'detection_review')
            && str_contains($request->body(), '{"a.jpg":42}'));
    });
});
