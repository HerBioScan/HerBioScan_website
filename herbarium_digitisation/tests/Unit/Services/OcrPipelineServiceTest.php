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

        expect(fn() => $svc->submitStoredImages('job-1', [], null, null, null))
            ->toThrow(\RuntimeException::class, 'aborted');
    });
});
