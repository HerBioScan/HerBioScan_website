<?php

use App\Services\ColourCorrectionService;
use App\Services\UploadStorageService;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;

uses(Tests\TestCase::class);

afterEach(fn() => Mockery::close());

describe('ColourCorrectionService', function () {
    it('can be instantiated', function () {
        $storage = Mockery::mock(UploadStorageService::class);
        Config::set('services.colour_correction.url', 'http://cc-service');
        $svc = new ColourCorrectionService($storage);
        expect($svc)->toBeInstanceOf(ColourCorrectionService::class);
    });

    it('submitStoredImages throws RuntimeException when file missing', function () {
        $storage = Mockery::mock(UploadStorageService::class);
        $storage->shouldReceive('absolutePath')
            ->andReturn('/nonexistent/path/image.jpg');

        Config::set('services.colour_correction.url', 'http://cc-service');

        $svc = new ColourCorrectionService($storage);

        expect(fn() => $svc->submitStoredImages('job-uuid', [
            ['stored_path' => 'some/path.jpg', 'original_filename' => 'image.jpg'],
        ]))->toThrow(\RuntimeException::class, 'Stored image not found');
    });

    it('submitStoredImages throws RuntimeException on HTTP failure', function () {
        $storage = Mockery::mock(UploadStorageService::class);
        $tmpFile = tempnam(sys_get_temp_dir(), 'cctest_');
        file_put_contents($tmpFile, 'fake-image-data');

        $storage->shouldReceive('absolutePath')->andReturn($tmpFile);

        Config::set('services.colour_correction.url', 'http://cc-service');

        Http::fake([
            'http://cc-service/*' => Http::response(['error' => 'server error'], 500),
        ]);

        $svc = new ColourCorrectionService($storage);

        expect(fn() => $svc->submitStoredImages('job-uuid', [
            ['stored_path' => 'some/path.jpg', 'original_filename' => 'image.jpg'],
        ]))->toThrow(\RuntimeException::class, 'Colour correction submission failed');

        unlink($tmpFile);
    });

    it('downloadCorrectedImage returns the response body on success', function () {
        $storage = Mockery::mock(UploadStorageService::class);
        Config::set('services.colour_correction.url', 'http://cc-service');

        Http::fake([
            'http://cc-service/api/v1/corrected/run_5/a_corrected.jpg' => Http::response('image-bytes', 200),
        ]);

        $svc = new ColourCorrectionService($storage);

        expect($svc->downloadCorrectedImage('run_5/a_corrected.jpg'))->toBe('image-bytes');
    });

    it('downloadCorrectedImage throws RuntimeException on HTTP failure', function () {
        $storage = Mockery::mock(UploadStorageService::class);
        Config::set('services.colour_correction.url', 'http://cc-service');

        Http::fake([
            'http://cc-service/*' => Http::response([], 404),
        ]);

        $svc = new ColourCorrectionService($storage);

        expect(fn() => $svc->downloadCorrectedImage('run_5/missing.jpg'))
            ->toThrow(\RuntimeException::class, 'Failed to download corrected image');
    });
});
