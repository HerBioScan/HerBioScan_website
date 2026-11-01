<?php

use App\Models\ExtractJob;
use App\Models\ExtractJobArtifact;
use App\Models\PlantMeasurement;
use Illuminate\Support\Facades\Storage;
use App\Models\User;

// The digitisation routes require a signed-in user. Ownership is not checked on them, so any user will do.
beforeEach(fn () => $this->actingAs(User::factory()->create(['role' => 'senior_botanist'])));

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
        'source_path' => 'run/Segmentation/Leaves/leaf.png',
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

it('splits leaf crops and non-leaf plant component crops into separate lists', function () {
    $job = ExtractJob::create([
        'external_job_id' => 'job-components-001',
        'job_name' => 'Components Run',
        'status' => 'completed',
    ]);

    $make = fn (string $path) => ExtractJobArtifact::create([
        'job_id' => $job->job_id,
        'source_path' => $path,
        'kind' => 'segmentation_image',
        'media_type' => 'image',
        'extension' => '.jpg',
        'mime_type' => 'image/jpeg',
        'storage_status' => 'pending',
    ]);

    $leaf = $make('run/Segmentation/Leaves/a__leaf_10-10-50-50.jpg');
    $flower = $make('run/Segmentation/PlantComponents/a__flower_one_20-20-60-60.jpg');
    $make('run/Crops/Plant/a__cls5_20-20-60-60.jpg');

    $response = $this->getJson("/api/digitisation/jobs/{$job->external_job_id}/outputs")->assertOk();

    expect(collect($response->json('segmentation_artifacts'))->pluck('artifact_id')->all())
        ->toBe([$leaf->artifact_id]);
    expect(collect($response->json('plant_component_artifacts'))->pluck('artifact_id')->all())
        ->toBe([$flower->artifact_id]);
});

it('resolves each crop class from its filename or from the matching Crops/Plant crop', function () {
    $job = ExtractJob::create([
        'external_job_id' => 'job-class-001',
        'job_name' => 'Class Run',
        'status' => 'completed',
    ]);

    $make = fn (string $path) => ExtractJobArtifact::create([
        'job_id' => $job->job_id,
        'source_path' => $path,
        'kind' => 'segmentation_image',
        'media_type' => 'image',
        'extension' => '.jpg',
        'mime_type' => 'image/jpeg',
        'storage_status' => 'pending',
    ]);

    // New-style: class is in the filename.
    $make('run/Segmentation/Leaves/a__leaf_partial_10-10-50-50.jpg');
    // Old-style: bare __leaf_<bbox>, class only recoverable from Crops/Plant (cls1 = leaf_partial).
    $make('run/Segmentation/Leaves/a__leaf_640-380-1245-1045.jpg');
    $make('run/Crops/Plant/a__cls1_640-380-1245-1045.jpg');
    // Old-style with no matching crop: class stays unknown.
    $make('run/Segmentation/Leaves/a__leaf_1-2-3-4.jpg');
    $make('run/Segmentation/PlantComponents/a__flower_one_20-20-60-60.jpg');

    $response = $this->getJson("/api/digitisation/jobs/{$job->external_job_id}/outputs")->assertOk();

    $byName = fn (string $list) => collect($response->json($list))
        ->mapWithKeys(fn ($a) => [basename($a['source_path']) => $a['component_class']]);

    expect($byName('segmentation_artifacts')->all())->toBe([
        'a__leaf_partial_10-10-50-50.jpg' => 'leaf_partial',
        'a__leaf_640-380-1245-1045.jpg' => 'leaf_partial',
        'a__leaf_1-2-3-4.jpg' => null,
    ]);
    expect($byName('plant_component_artifacts')->all())->toBe([
        'a__flower_one_20-20-60-60.jpg' => 'flower_one',
    ]);
});
