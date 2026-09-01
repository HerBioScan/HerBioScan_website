<?php

use App\Services\OcrPipelineService;
use App\Services\UploadStorageService;
use Illuminate\Http\Client\Request as ClientRequest;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;

uses(Tests\TestCase::class);

afterEach(fn() => Mockery::close());

describe('OcrPipelineService', function () {
    it('can be instantiated', function () {
        $storage = Mockery::mock(UploadStorageService::class);
        Config::set('services.ocr_pipeline.url', 'http://ocr-service');
        $svc = new OcrPipelineService($storage);
        expect($svc)->toBeInstanceOf(OcrPipelineService::class);
    });

    it('throws RuntimeException when submission fails', function () {
        $storage = Mockery::mock(UploadStorageService::class);
        $storage->shouldReceive('absolutePath')
            ->andReturn(sys_get_temp_dir() . '/nonexistent.jpg');

        Config::set('services.ocr_pipeline.url', 'http://ocr-service');

        Http::fake([
            'http://ocr-service/*' => Http::response([], 500),
        ]);

        $svc = new OcrPipelineService($storage);

        expect(fn() => $svc->submitStoredImages('job-1', [], null, null, null))
            ->toThrow(\RuntimeException::class, 'aborted');
    });

    it('submits the corrected copy from SeaweedFS instead of the original when available', function () {
        Storage::fake('s3');
        Storage::disk('s3')->put('digitisation/corrected/job-1/a_corrected.jpg', 'corrected-bytes');

        $storage = Mockery::mock(UploadStorageService::class);
        $storage->shouldNotReceive('absolutePath');

        Config::set('services.ocr_pipeline.url', 'http://ocr-service');
        Http::fake(['http://ocr-service/*' => Http::response(['status' => 'accepted'], 200)]);

        $svc = new OcrPipelineService($storage);

        $svc->submitStoredImages('job-1', [[
            'stored_path' => 'some/path.jpg',
            'original_filename' => 'a.jpg',
            'corrected_storage_path' => 'digitisation/corrected/job-1/a_corrected.jpg',
        ]], null, null, null);

        Http::assertSent(function ($request) {
            return str_contains($request->body(), 'corrected-bytes');
        });
    });
});
