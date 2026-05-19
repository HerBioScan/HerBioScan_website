<?php

use App\Models\ExtractJob;
use App\Services\ImageQualityCheckStateService;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(Tests\TestCase::class, RefreshDatabase::class);

afterEach(fn() => Mockery::close());

describe('ImageQualityCheckCallbackController::status', function () {
    it('returns 200 with ignored message when job not found', function () {
        $response = $this->postJson('/api/internal/iqc/jobs/nonexistent-uuid/status', [
            'status' => 'running',
        ]);
        $response->assertStatus(200);
        $response->assertJsonFragment(['message' => 'Job not found, callback ignored.']);
    });

    it('returns 200 OK when job found and callback applied', function () {
        $this->mock(ImageQualityCheckStateService::class, function ($mock) {
            $mock->shouldReceive('applyCallback')->once();
        });

        $job = ExtractJob::create([
            'external_job_id' => 'iqc-job-uuid',
            'status' => 'running',
        ]);

        $response = $this->postJson('/api/internal/iqc/jobs/iqc-job-uuid/status', [
            'status' => 'running',
        ]);
        $response->assertStatus(200);
        $response->assertJsonFragment(['message' => 'OK']);
    });

    it('returns 200 even when applyCallback throws', function () {
        $this->mock(ImageQualityCheckStateService::class, function ($mock) {
            $mock->shouldReceive('applyCallback')
                ->andThrow(new \RuntimeException('boom'));
        });

        $job = ExtractJob::create([
            'external_job_id' => 'iqc-fail-uuid',
            'status' => 'running',
        ]);

        $response = $this->postJson('/api/internal/iqc/jobs/iqc-fail-uuid/status', [
            'status' => 'running',
        ]);
        $response->assertStatus(200);
    });
});
