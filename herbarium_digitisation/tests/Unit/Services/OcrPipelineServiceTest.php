<?php

use App\Services\OcrPipelineService;
use App\Services\UploadStorageService;
use Illuminate\Http\Client\Request as ClientRequest;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;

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

        expect(fn() => $svc->submitStoredImages('job-1', [], null))
            ->toThrow(\RuntimeException::class, 'aborted');
    });

    it('always submits the original upload, never a corrected copy', function () {
        $storage = Mockery::mock(UploadStorageService::class);
        $tmpFile = tempnam(sys_get_temp_dir(), 'ocrpipelinetest_');
        file_put_contents($tmpFile, 'original-bytes');

        $storage->shouldReceive('absolutePath')
            ->with('some/path.jpg')
            ->andReturn($tmpFile);

        Config::set('services.ocr_pipeline.url', 'http://ocr-service');
        Http::fake(['http://ocr-service/*' => Http::response(['status' => 'accepted'], 200)]);

        $svc = new OcrPipelineService($storage);

        $svc->submitStoredImages('job-1', [[
            'stored_path' => 'some/path.jpg',
            'original_filename' => 'a.jpg',
        ]], null);

        Http::assertSent(function ($request) {
            return str_contains($request->body(), 'original-bytes');
        });

        unlink($tmpFile);
    });
});
