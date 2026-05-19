<?php

use App\Services\LeafMachine2Service;
use App\Services\UploadStorageService;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;

uses(Tests\TestCase::class);

afterEach(fn() => Mockery::close());

describe('LeafMachine2Service', function () {
    it('can be instantiated', function () {
        $storage = Mockery::mock(UploadStorageService::class);
        Config::set('services.leafmachine2.url', 'http://lm2-service');
        $svc = new LeafMachine2Service($storage);
        expect($svc)->toBeInstanceOf(LeafMachine2Service::class);
    });

    it('submitStoredImages throws RuntimeException on HTTP failure', function () {
        $storage = Mockery::mock(UploadStorageService::class);
        $tmpFile = tempnam(sys_get_temp_dir(), 'lm2test_');
        file_put_contents($tmpFile, 'fake-image-data');

        $storage->shouldReceive('absolutePath')->andReturn($tmpFile);

        Config::set('services.leafmachine2.url', 'http://lm2-service');

        Http::fake([
            'http://lm2-service/*' => Http::response(['error' => 'server error'], 500),
        ]);

        $svc = new LeafMachine2Service($storage);

        expect(fn() => $svc->submitStoredImages(
            'job-uuid',
            'Test Run',
            [['stored_path' => 'some/path.jpg', 'original_filename' => 'path.jpg']],
        ))->toThrow(\RuntimeException::class);

        unlink($tmpFile);
    });

    it('downloadResultFile throws RuntimeException on HTTP failure', function () {
        $storage = Mockery::mock(UploadStorageService::class);
        Config::set('services.leafmachine2.url', 'http://lm2-service');

        Http::fake([
            'http://lm2-service/*' => Http::response([], 404),
        ]);

        $svc = new LeafMachine2Service($storage);

        expect(fn() => $svc->downloadResultFile('job-uuid', 'results.csv'))
            ->toThrow(\RuntimeException::class);
    });
});
