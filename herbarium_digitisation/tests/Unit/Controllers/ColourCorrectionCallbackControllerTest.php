<?php

use App\Models\ExtractJob;
use App\Services\ColourCorrectionStateService;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(Tests\TestCase::class, RefreshDatabase::class);

afterEach(fn() => Mockery::close());

describe('ColourCorrectionCallbackController::status', function () {
    it('returns 200 with ignored message when job not found', function () {
        config(['services.colour_correction.callback_token' => 'cc-test-secret']);

        $response = $this->postJson('/api/internal/colour-correction/jobs/nonexistent-uuid/status', [
            'status' => 'running',
        ], ['Authorization' => 'Bearer cc-test-secret']);
        $response->assertStatus(200);
        $response->assertJsonFragment(['message' => 'Job not found, callback ignored.']);
    });

    it('returns 200 OK when job found and callback applied', function () {
        config(['services.colour_correction.callback_token' => 'cc-test-secret']);

        $this->mock(ColourCorrectionStateService::class, function ($mock) {
            $mock->shouldReceive('applyCallback')->once();
        });

        ExtractJob::create([
            'external_job_id' => 'cc-job-uuid',
            'status' => 'accepted',
        ]);

        $response = $this->postJson('/api/internal/colour-correction/jobs/cc-job-uuid/status', [
            'status' => 'running',
        ], ['Authorization' => 'Bearer cc-test-secret']);
        $response->assertStatus(200);
        $response->assertJsonFragment(['message' => 'OK']);
    });

    it('returns 200 even when applyCallback throws', function () {
        config(['services.colour_correction.callback_token' => 'cc-test-secret']);

        $this->mock(ColourCorrectionStateService::class, function ($mock) {
            $mock->shouldReceive('applyCallback')
                ->andThrow(new \RuntimeException('boom'));
        });

        ExtractJob::create([
            'external_job_id' => 'cc-fail-uuid',
            'status' => 'accepted',
        ]);

        $response = $this->postJson('/api/internal/colour-correction/jobs/cc-fail-uuid/status', [
            'status' => 'running',
        ], ['Authorization' => 'Bearer cc-test-secret']);
        $response->assertStatus(200);
    });

    it('rejects decision values outside corrected/skipped/failed', function () {
        config(['services.colour_correction.callback_token' => 'cc-test-secret']);

        ExtractJob::create([
            'external_job_id' => 'cc-bad-decision-uuid',
            'status' => 'accepted',
        ]);

        $response = $this->postJson('/api/internal/colour-correction/jobs/cc-bad-decision-uuid/status', [
            'status' => 'completed',
            'images' => [
                ['stored_path' => 'uploads/a.jpg', 'decision' => 'accept'],
            ],
        ], ['Authorization' => 'Bearer cc-test-secret']);

        $response->assertStatus(422);
    });
});
