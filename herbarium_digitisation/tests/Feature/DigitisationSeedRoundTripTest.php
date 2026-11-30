<?php

use App\Models\ExtractJob;
use App\Models\ExtractJobComponent;
use App\Models\ExtractJobImage;
use App\Models\HerbariumSheets;
use App\Models\Institutions;
use App\Models\PlantMeasurement;
use Database\Seeders\RealDigitisationJobSeeder;
use Illuminate\Support\Facades\File;

it('replays an exported job with its review statuses, sheet location and institution', function () {
    $institution = Institutions::create(['institution_name' => 'Harvard University', 'address' => 'Cambridge']);
    $job = ExtractJob::create(['external_job_id' => 'rt-1', 'job_name' => 'figure-rt', 'status' => 'completed']);
    $image = ExtractJobImage::create(['job_id' => $job->job_id, 'original_filename' => 'rt.jpg', 'stored_path' => 'rt/rt.jpg']);
    foreach (['rt__leaf_0' => 'confirmed', 'rt__leaf_1' => 'deleted'] as $name => $status) {
        $image->components()->create(['class_id' => 0, 'class_name' => 'leaf_whole', 'leaf_name' => $name, 'status' => $status, 'source' => 'model', 'polygon' => [[0, 0], [10, 0], [10, 10]]]);
        PlantMeasurement::create(['job_id' => $job->job_id, 'component_name' => $name, 'area' => 10]);
    }
    HerbariumSheets::create([
        'source_image_id' => $image->image_id, 'region' => 'Sarawak', 'gbif_id' => '123', 'coordinates_approximate' => true,
        'collection_date' => '1970-01-01', 'institution_id' => $institution->institution_id,
        'institution_name' => 'Harvard University Herbaria (A)',
    ]);

    $dir = storage_path('framework/testing/seed-round-trip');
    $databasePath = database_path();
    try {
        $this->artisan('digitisation:export-seed', [
            '--job-name-prefix' => 'figure-', '--data-dir' => "{$dir}/data/real_jobs", '--no-assets' => true,
        ])->assertSuccessful();

        HerbariumSheets::query()->delete();
        $job->delete();
        expect(ExtractJobComponent::count())->toBe(0);

        app()->useDatabasePath($dir);
        $this->seed(RealDigitisationJobSeeder::class);
    } finally {
        app()->useDatabasePath($databasePath);
        File::deleteDirectory($dir);
    }

    $sheet = HerbariumSheets::sole();
    expect($sheet->institution_id)->toBe($institution->institution_id)
        ->and($sheet->institution_name)->toBe('Harvard University Herbaria (A)')
        ->and($sheet->region)->toBe('Sarawak')
        ->and($sheet->gbif_id)->toEqual('123')
        ->and($sheet->coordinates_approximate)->toBeTrue()
        ->and($sheet->collection_date->toDateString())->toBe('1970-01-01')
        ->and(ExtractJobComponent::orderBy('leaf_name')->pluck('status')->all())->toBe(['confirmed', 'deleted'])
        ->and(PlantMeasurement::pluck('component_type')->unique()->all())->toBe(['leaf_whole']);
});
