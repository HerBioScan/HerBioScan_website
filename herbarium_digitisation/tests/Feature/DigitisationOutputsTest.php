<?php

use App\Models\ExtractJob;
use App\Models\ExtractJobArtifact;
use App\Models\PlantMeasurement;
use Illuminate\Support\Facades\Storage;

it('returns persisted measurements and segmented artifacts for a job', function () {
    Storage::fake('local');

    $job = ExtractJob::create([
        'external_job_id' => 'job-segmented-001',
        'job_name' => 'Segmented Run',
        'status' => 'completed',
        'result_files' => ['run/Data/Measurements/run_MEASUREMENTS.csv'],
        'callback_payload' => [
            'results_data' => [
                [
                    'filename' => 'leaf.png',
                    'component_name' => 'leaf',
                ],
            ],
        ],
    ]);

    PlantMeasurement::create([
        'job_id' => $job->job_id,
        'component_name' => 'leaf',
        'component_type' => 'whole_leaf',
        'perimeter' => 15.2,
        'area' => 44.8,
        'bbox_min_long_side' => 9.5,
        'bbox_min_short_side' => 4.6,
        'units' => 1,
        'conversion_factor' => 2.0,
        'aspect_ratio' => '2.06',
    ]);

    Storage::disk('local')->put('digitisation/outputs/job-segmented-001/leaf.png', 'image-bytes');

    $segmentedArtifact = ExtractJobArtifact::create([
        'job_id' => $job->job_id,
        'source_path' => 'run/Plant_Components/Segmentation_Whole_Leaves/leaf.png',
        'kind' => 'segmentation_image',
        'media_type' => 'image',
        'extension' => '.png',
        'mime_type' => 'image/png',
        'source_size_bytes' => 11,
        'storage_disk' => 'local',
        'storage_path' => 'digitisation/outputs/job-segmented-001/leaf.png',
        'stored_size_bytes' => 11,
        'storage_status' => 'stored',
    ]);

    // Non-segmentation artifact should not appear in the segmentation list.
    ExtractJobArtifact::create([
        'job_id' => $job->job_id,
        'source_path' => 'run/Data/Measurements/run_MEASUREMENTS.csv',
        'kind' => 'measurements_csv',
        'media_type' => 'table',
        'extension' => '.csv',
        'mime_type' => 'text/csv',
        'storage_status' => 'pending',
    ]);

    $response = $this->getJson("/api/digitisation/jobs/{$job->external_job_id}/outputs");

    $response->assertOk()
        ->assertJsonPath('job_id', $job->external_job_id)
        ->assertJsonPath('measurements.0.component_name', 'leaf')
        ->assertJsonPath('measurements.0.source_filename', 'leaf.png')
        ->assertJsonPath('segmentation_artifacts.0.artifact_id', $segmentedArtifact->artifact_id)
        ->assertJsonPath('segmentation_artifacts.0.storage_status', 'stored');

    expect($response->json('segmentation_artifacts'))->toHaveCount(1);
});

it('streams persisted segmented artifact preview from storage', function () {
    Storage::fake('local');

    $job = ExtractJob::create([
        'external_job_id' => 'job-segmented-002',
        'job_name' => 'Preview Run',
        'status' => 'completed',
    ]);

    Storage::disk('local')->put('digitisation/outputs/job-segmented-002/leaf_preview.png', 'preview-bytes');

    $artifact = ExtractJobArtifact::create([
        'job_id' => $job->job_id,
        'source_path' => 'run/Segmentation overlays/leaf_preview.png',
        'kind' => 'segmentation_image',
        'media_type' => 'image',
        'extension' => '.png',
        'mime_type' => 'image/png',
        'storage_disk' => 'local',
        'storage_path' => 'digitisation/outputs/job-segmented-002/leaf_preview.png',
        'stored_size_bytes' => 13,
        'storage_status' => 'stored',
    ]);

    $response = $this->get("/api/digitisation/jobs/{$job->external_job_id}/artifacts/{$artifact->artifact_id}/preview");

    $response->assertOk();
    $response->assertHeader('Content-Type', 'image/png');
});
