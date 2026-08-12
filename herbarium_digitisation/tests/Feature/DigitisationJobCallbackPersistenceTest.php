<?php

use App\Models\ExtractJob;
use App\Models\ExtractJobArtifact;
use App\Models\PlantMeasurement;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;

it('persists measurements and segmented artifacts from herbascan completion callback idempotently', function () {
    Storage::fake('local');

    config()->set('services.herbascan.url', 'http://herbascan.test');
    config()->set('services.herbascan.callback_token', 'herbascan-test-secret');

    Http::fake([
        'http://herbascan.test/api/v1/jobs/*' => Http::sequence()
            ->push('segmented-image-bytes', 200, ['Content-Type' => 'image/png']),
    ]);

    $job = ExtractJob::create([
        'external_job_id' => 'job-callback-001',
        'job_name' => 'Callback Run',
        'status' => 'running',
        'progress_step' => 'pipeline_running',
    ]);

    $payload = [
        'status' => 'completed',
        'progress_step' => 'pipeline_completed',
        'result_files' => [
            'run/Data/Measurements/run_MEASUREMENTS.csv',
            'run/Plant_Components/Segmentation_Whole_Leaves/leaf_1.png',
        ],
        'output_path' => 'D:/herbascan/outputs/job-callback-001',
        'results_data' => [
            [
                'filename' => 'leaf_1.jpg',
                'component_name' => 'leaf',
                'component_type' => 'whole_leaf',
                'area' => 12.5,
                'perimeter' => 8.2,
                'bbox_min_long_side' => 4.4,
                'bbox_min_short_side' => 2.1,
                'units' => 1,
                'conversion_factor_applied' => 2.0,
                'aspect_ratio' => 2.09,
            ],
        ],
        'result_artifacts' => [
            [
                'path' => 'run/Plant_Components/Segmentation_Whole_Leaves/leaf_1.png',
                'kind' => 'segmentation_image',
                'media_type' => 'image',
                'extension' => '.png',
                'mime_type' => 'image/png',
                'size_bytes' => 21,
            ],
        ],
    ];

    $headers = ['Authorization' => 'Bearer herbascan-test-secret'];
    $first = $this->postJson("/api/internal/herbascan/jobs/{$job->external_job_id}/status", $payload, $headers);
    $first->assertOk()->assertJsonPath('message', 'OK');

    $job->refresh();

    expect($job->status)->toBe('completed');
    expect(PlantMeasurement::where('job_id', $job->job_id)->count())->toBe(1);
    expect(ExtractJobArtifact::where('job_id', $job->job_id)->count())->toBe(1);

    $artifact = ExtractJobArtifact::where('job_id', $job->job_id)->firstOrFail();
    expect($artifact->storage_status)->toBe('stored');
    expect($artifact->storage_path)->not->toBeNull();

    Storage::disk('local')->assertExists((string) $artifact->storage_path);

    // Replay the same callback: should stay idempotent and keep stored state.
    $second = $this->postJson("/api/internal/herbascan/jobs/{$job->external_job_id}/status", $payload, $headers);
    $second->assertOk()->assertJsonPath('message', 'OK');

    $artifact->refresh();
    expect($artifact->storage_status)->toBe('stored');
    expect(ExtractJobArtifact::where('job_id', $job->job_id)->count())->toBe(1);
    expect(PlantMeasurement::where('job_id', $job->job_id)->count())->toBe(1);
});
