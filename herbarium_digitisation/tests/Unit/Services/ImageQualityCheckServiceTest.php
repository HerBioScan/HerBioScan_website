<?php

use App\Services\ImageQualityCheckService;
use App\Services\UploadStorageService;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;

uses(Tests\TestCase::class);

afterEach(fn() => Mockery::close());

describe('ImageQualityCheckService', function () {
    it('can be instantiated', function () {
        $storage = Mockery::mock(UploadStorageService::class);
        Config::set('services.image_quality_check.url', 'http://iqc-service');
        $svc = new ImageQualityCheckService($storage);
        expect($svc)->toBeInstanceOf(ImageQualityCheckService::class);
    });

    it('submitStoredImages throws RuntimeException when file missing', function () {
        $storage = Mockery::mock(UploadStorageService::class);
        $storage->shouldReceive('absolutePath')
            ->andReturn('/nonexistent/path/image.jpg');

        Config::set('services.image_quality_check.url', 'http://iqc-service');

        $svc = new ImageQualityCheckService($storage);

        expect(fn() => $svc->submitStoredImages('job-uuid', [
            ['stored_path' => 'some/path.jpg', 'original_filename' => 'image.jpg'],
        ]))->toThrow(\RuntimeException::class, 'Stored image not found');
    });

    it('submitStoredImages throws RuntimeException on HTTP failure', function () {
        $storage = Mockery::mock(UploadStorageService::class);
        $tmpFile = tempnam(sys_get_temp_dir(), 'iqctest_');
        file_put_contents($tmpFile, 'fake-image-data');

        $storage->shouldReceive('absolutePath')->andReturn($tmpFile);

        Config::set('services.image_quality_check.url', 'http://iqc-service');

        Http::fake([
            'http://iqc-service/*' => Http::response(['error' => 'server error'], 500),
        ]);

        $svc = new ImageQualityCheckService($storage);

        expect(fn() => $svc->submitStoredImages('job-uuid', [
            ['stored_path' => 'some/path.jpg', 'original_filename' => 'image.jpg'],
        ]))->toThrow(\RuntimeException::class, 'IQC submission failed');

        unlink($tmpFile);
    });
});
