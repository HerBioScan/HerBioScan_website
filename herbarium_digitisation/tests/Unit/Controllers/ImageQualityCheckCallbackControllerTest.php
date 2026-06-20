<?php

use App\Models\ExtractJob;
use App\Services\ImageQualityCheckStateService;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(Tests\TestCase::class, RefreshDatabase::class);

afterEach(fn() => Mockery::close());

describe('ImageQualityCheckCallbackController::status', function () {
    it('returns 200 with ignored message when job not found', function () {
        config(['services.image_quality_check.callback_token' => 'iqc-test-secret']);

        $response = $this->postJson('/api/internal/iqc/jobs/nonexistent-uuid/status', [
            'status' => 'running',
        ], ['Authorization' => 'Bearer iqc-test-secret']);
        $response->assertStatus(200);
        $response->assertJsonFragment(['message' => 'Job not found, callback ignored.']);
    });

    it('returns 200 OK when job found and callback applied', function () {
        config(['services.image_quality_check.callback_token' => 'iqc-test-secret']);

        $this->mock(ImageQualityCheckStateService::class, function ($mock) {
            $mock->shouldReceive('applyCallback')->once();
        });

        ExtractJob::create([
            'external_job_id' => 'iqc-job-uuid',
            'status' => 'running',
        ]);

        $response = $this->postJson('/api/internal/iqc/jobs/iqc-job-uuid/status', [
            'status' => 'running',
        ], ['Authorization' => 'Bearer iqc-test-secret']);
        $response->assertStatus(200);
        $response->assertJsonFragment(['message' => 'OK']);
    });

    it('returns 200 even when applyCallback throws', function () {
        config(['services.image_quality_check.callback_token' => 'iqc-test-secret']);

        $this->mock(ImageQualityCheckStateService::class, function ($mock) {
            $mock->shouldReceive('applyCallback')
                ->andThrow(new \RuntimeException('boom'));
        });

        ExtractJob::create([
            'external_job_id' => 'iqc-fail-uuid',
            'status' => 'running',
        ]);

        $response = $this->postJson('/api/internal/iqc/jobs/iqc-fail-uuid/status', [
            'status' => 'running',
        ], ['Authorization' => 'Bearer iqc-test-secret']);
        $response->assertStatus(200);
    });
});
