<?php

use App\Models\ExtractJob;
use Illuminate\Support\Facades\DB;

it('auto-fills blank coordinates from geocoding when locality is provided', function () {
    DB::table('geonames')->insert([
        'geoname_id'    => 1,
        'name'          => 'Kinabalu',
        'feature_class' => 'T',
        'country_code'  => 'MY',
        'latitude'      => 6.05,
        'longitude'     => 116.55,
        'population'    => 0,
    ]);

    $job = ExtractJob::create([
        'external_job_id' => 'geo-save-test-001',
        'job_name'        => 'Geo Save Test',
        'status'          => 'running',
        'progress_step'   => 'pipeline_running',
    ]);

    $image = $job->images()->create([
        'original_filename' => 'specimen.jpg',
        'stored_path'       => 'uploads/specimen.jpg',
        'iqc_status'        => 'accepted',
    ]);

    $response = $this->postJson(
        "/api/digitisation/jobs/{$job->external_job_id}/images/{$image->image_id}/details",
        [
            'editable_details' => [
                'coordinates' => '',
                'locality'    => 'Kinabalu',
                'country'     => 'malaysia',
            ],
        ]
    );

    $response->assertOk()
        ->assertJsonPath('message', 'Image details saved.');

    $coords = $response->json('editable_details.coordinates');
    expect($coords)->not->toBeEmpty()
        ->and($coords)->toContain('6.05')
        ->and($coords)->toContain('116.55');
});

it('does not overwrite coordinates that are already filled', function () {
    $job = ExtractJob::create([
        'external_job_id' => 'geo-save-test-002',
        'job_name'        => 'Geo Save Test 2',
        'status'          => 'running',
        'progress_step'   => 'pipeline_running',
    ]);

    $image = $job->images()->create([
        'original_filename' => 'specimen.jpg',
        'stored_path'       => 'uploads/specimen.jpg',
        'iqc_status'        => 'accepted',
    ]);

    $response = $this->postJson(
        "/api/digitisation/jobs/{$job->external_job_id}/images/{$image->image_id}/details",
        [
            'editable_details' => [
                'coordinates' => '1.234, 5.678',
                'locality'    => 'Kinabalu',
                'country'     => 'malaysia',
            ],
        ]
    );

    $response->assertOk();
    expect($response->json('editable_details.coordinates'))->toBe('1.234, 5.678');
});

it('skips geocoding when no coordinates key is present in editable_details', function () {
    $job = ExtractJob::create([
        'external_job_id' => 'geo-save-test-003',
        'job_name'        => 'Geo Save Test 3',
        'status'          => 'running',
        'progress_step'   => 'pipeline_running',
    ]);

    $image = $job->images()->create([
        'original_filename' => 'specimen.jpg',
        'stored_path'       => 'uploads/specimen.jpg',
        'iqc_status'        => 'accepted',
    ]);

    $response = $this->postJson(
        "/api/digitisation/jobs/{$job->external_job_id}/images/{$image->image_id}/details",
        [
            'editable_details' => [
                'locality' => 'Kinabalu',
                'country'  => 'malaysia',
            ],
        ]
    );

    $response->assertOk();
    expect($response->json('editable_details'))->not->toHaveKey('coordinates');
});

it('skips geocoding when locality is absent from editable_details', function () {
    $job = ExtractJob::create([
        'external_job_id' => 'geo-save-test-004',
        'job_name'        => 'Geo Save Test 4',
        'status'          => 'running',
        'progress_step'   => 'pipeline_running',
    ]);

    $image = $job->images()->create([
        'original_filename' => 'specimen.jpg',
        'stored_path'       => 'uploads/specimen.jpg',
        'iqc_status'        => 'accepted',
    ]);

    $response = $this->postJson(
        "/api/digitisation/jobs/{$job->external_job_id}/images/{$image->image_id}/details",
        [
            'editable_details' => [
                'coordinates' => '',
                'country'     => 'malaysia',
            ],
        ]
    );

    $response->assertOk();
    // No locality → geocode never called → coordinates stays empty
    expect($response->json('editable_details.coordinates'))->toBe('');
});

it('returns 404 when job not found', function () {
    $this->postJson(
        '/api/digitisation/jobs/nonexistent-job-id/images/1/details',
        ['editable_details' => ['locality' => 'Test']]
    )->assertStatus(404);
});

it('returns 404 when image not found for job', function () {
    $job = ExtractJob::create([
        'external_job_id' => 'geo-save-test-005',
        'job_name'        => 'Geo Save Test 5',
        'status'          => 'running',
        'progress_step'   => 'pipeline_running',
    ]);

    $this->postJson(
        "/api/digitisation/jobs/{$job->external_job_id}/images/99999/details",
        ['editable_details' => ['locality' => 'Test']]
    )->assertStatus(404);
});

it('returns 422 when editable_details is missing from request', function () {
    $job = ExtractJob::create([
        'external_job_id' => 'geo-save-test-006',
        'job_name'        => 'Geo Save Test 6',
        'status'          => 'running',
        'progress_step'   => 'pipeline_running',
    ]);

    $image = $job->images()->create([
        'original_filename' => 'specimen.jpg',
        'stored_path'       => 'uploads/specimen.jpg',
        'iqc_status'        => 'accepted',
    ]);

    $this->postJson(
        "/api/digitisation/jobs/{$job->external_job_id}/images/{$image->image_id}/details",
        []
    )->assertStatus(422);
});
