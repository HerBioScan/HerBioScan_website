<?php

use App\Models\ExtractJob;
use App\Services\OcrJobStateService;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(Tests\TestCase::class, RefreshDatabase::class);

afterEach(fn() => Mockery::close());

describe('OcrJobCallbackController::status', function () {
    it('returns 200 with ignored message when job not found', function () {
        config(['services.ocr_pipeline.callback_token' => 'ocr-test-secret']);

        $response = $this->postJson('/api/internal/ocr/jobs/no-such-job/status', [
            'status' => 'running',
        ], ['Authorization' => 'Bearer ocr-test-secret']);
        $response->assertStatus(200);
        $response->assertJsonFragment(['message' => 'Job not found, callback ignored.']);
    });

    it('returns 200 OK and calls applyCallback when job found', function () {
        config(['services.ocr_pipeline.callback_token' => 'ocr-test-secret']);

        $this->mock(OcrJobStateService::class, function ($mock) {
            $mock->shouldReceive('applyCallback')->once();
        });

        ExtractJob::create([
            'external_job_id' => 'ocr-job-uuid',
            'status'          => 'running',
        ]);

        $response = $this->postJson('/api/internal/ocr/jobs/ocr-job-uuid/status', [
            'status' => 'completed',
        ], ['Authorization' => 'Bearer ocr-test-secret']);
        $response->assertStatus(200);
        $response->assertJsonFragment(['message' => 'OK']);
    });
});
