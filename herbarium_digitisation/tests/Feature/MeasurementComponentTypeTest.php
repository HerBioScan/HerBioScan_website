<?php

use App\Models\ExtractJob;
use App\Models\ExtractJobComponent;
use App\Models\ExtractJobImage;
use App\Models\HerbariumSheets;
use App\Models\Institutions;
use App\Models\PlantMeasurement;
use App\Models\PlantSpecies;
use App\Models\User;
use App\Services\ComponentIngestService;
use App\Services\PlantMeasurementAggregationService;
use Illuminate\Support\Facades\Http;

/**
 * One species with one sheet from one job, and a measured leaf per entry of $leaves:
 *   ['type' => stored component_type (null = as Herbascan sent it), 'class' => the component's class,
 *    'status' => component status, 'area' => .., 'perimeter' => .., 'ratio' => .., 'no_component' => true to skip it]
 *
 * @return array{plant: PlantSpecies, sheet: HerbariumSheets, job: ExtractJob, image: ExtractJobImage}
 */
function measuredSpecies(string $name, array $leaves, string $suffix = 'a'): array
{
    $job = ExtractJob::create(['external_job_id' => "job-mct-{$suffix}", 'job_name' => 'm', 'status' => 'completed']);
    $image = ExtractJobImage::create([
        'job_id' => $job->job_id, 'original_filename' => "{$suffix}.jpg", 'stored_path' => "{$suffix}.jpg", 'accepted_for_submission' => true,
    ]);
    $plant = PlantSpecies::create(['scientific_name' => $name]);
    $sheet = HerbariumSheets::create([
        'plant_id' => $plant->plant_id,
        'source_image_id' => $image->image_id,
        'institution_id' => Institutions::query()->value('institution_id') ?? Institutions::create(['institution_name' => 'Test'])->institution_id,
        'collector_name' => 'A. Collector',
    ]);

    foreach ($leaves as $i => $leaf) {
        $leafName = "{$suffix}__leaf_{$i}";
        PlantMeasurement::create([
            'job_id' => $job->job_id,
            'component_name' => $leafName,
            'component_type' => $leaf['type'] ?? null,
            'area' => $leaf['area'],
            'perimeter' => $leaf['perimeter'] ?? $leaf['area'] * 2,
            'aspect_ratio' => $leaf['ratio'] ?? '2.0',
            'units' => 1,
            'conversion_factor' => 1,
        ]);

        if (empty($leaf['no_component'])) {
            $image->components()->create([
                'class_id' => 0, 'class_name' => $leaf['class'] ?? 'leaf_whole', 'leaf_name' => $leafName,
                'polygon' => [[0, 0], [1, 0], [1, 1]], 'status' => $leaf['status'] ?? 'pending', 'source' => 'model',
            ]);
        }
    }

    return compact('plant', 'sheet', 'job', 'image');
}

function stats(array $species, bool $verified = false): array
{
    return (new PlantMeasurementAggregationService)
        ->averagesByPlantIds([$species['plant']->plant_id], $verified)[$species['plant']->plant_id] ?? [];
}

it('sets component_type from the pipeline class when components are ingested', function () {
    $s = measuredSpecies('Dipterocarpus alatus', [
        ['type' => null, 'area' => 10],
        ['type' => null, 'area' => 20, 'no_component' => true], // nothing to take a class from
    ]);
    // ingest brings its own components: drop the fixture's and let the document create them
    ExtractJobComponent::query()->delete();
    $s['image']->update(['components_imported_at' => null]);

    config()->set('services.herbascan.url', 'http://herbascan.test');
    Http::fake(['*' => Http::response([
        'filename' => 'a.jpg', 'width' => 100, 'height' => 100, 'px_per_cm' => 10.0,
        'components' => [
            ['class_id' => 0, 'class_name' => 'leaf_whole', 'polygon' => [[0, 0], [9, 0], [9, 9]], 'leaf_name' => 'a__leaf_0'],
            ['class_id' => 1, 'class_name' => 'leaf_partial', 'polygon' => [[0, 0], [9, 0], [9, 9]], 'leaf_name' => 'a__leaf_1'],
        ],
    ])]);

    app(ComponentIngestService::class)->ingest($s['job'], ['run/Data/Components/a.jpg.json']);

    expect(PlantMeasurement::orderBy('measurement_id')->pluck('component_type')->all())->toBe(['leaf_whole', 'leaf_partial']);
});

it('backfills null component types from the matching component and leaves everything else alone', function () {
    $s = measuredSpecies('Dipterocarpus alatus', [
        ['type' => null, 'class' => 'leaf_whole', 'area' => 10],
        ['type' => null, 'class' => 'leaf_partial', 'area' => 20],
        ['type' => 'blade', 'class' => 'leaf_whole', 'area' => 30],        // already typed: never overwritten
        ['type' => null, 'area' => 40, 'no_component' => true],            // no component: stays null
    ]);

    $migration = require database_path('migrations/2026_11_30_000000_backfill_plant_measurement_component_type.php');
    $migration->up();

    expect(PlantMeasurement::orderBy('measurement_id')->pluck('component_type')->all())
        ->toBe(['leaf_whole', 'leaf_partial', 'blade', null]);

    // running it again is a no-op
    expect(PlantMeasurement::fillComponentTypes())->toBe(0);
});

it('averages whole leaves only; partial leaves are just counted', function () {
    $s = measuredSpecies('Dipterocarpus borneensis', [
        ['type' => 'leaf_whole', 'area' => 10],
        ['type' => 'leaf_whole', 'area' => 20],
        ['type' => 'leaf_partial', 'area' => 1000],
    ]);

    $stats = stats($s);

    expect($stats['leaf_whole']['count'])->toBe(2)
        ->and($stats['leaf_whole']['avg_area'])->toBe(15.0)
        ->and($stats['leaf_partial'])->toBe(['count' => 1]);

    // the gallery sliders are sized from whole leaves only
    expect(array_keys((new PlantMeasurementAggregationService)->globalBoundsByComponentType()))->toBe(['leaf_whole']);
});

it('reads a measurement without a stored type through its component, and folds whole_leaf into leaf_whole', function () {
    $s = measuredSpecies('Dipterocarpus alatus', [
        ['type' => null, 'class' => 'leaf_whole', 'area' => 10],        // never backfilled
        ['type' => 'whole_leaf', 'area' => 30, 'no_component' => true], // legacy name
        ['type' => null, 'area' => 99, 'no_component' => true],         // no type anywhere: not counted
    ]);

    $stats = stats($s);

    expect(array_keys($stats))->toBe(['leaf_whole'])
        ->and($stats['leaf_whole']['count'])->toBe(2)
        ->and($stats['leaf_whole']['avg_area'])->toBe(20.0);
});

it('reports SD, min and max beside the mean, with a numeric aspect ratio', function () {
    $s = measuredSpecies('Dipterocarpus alatus', [
        ['type' => 'leaf_whole', 'area' => 10, 'perimeter' => 4, 'ratio' => '1.5'],
        ['type' => 'leaf_whole', 'area' => 20, 'perimeter' => 8, 'ratio' => '2.5'],
        ['type' => 'leaf_whole', 'area' => 30, 'perimeter' => 12, 'ratio' => 'n/a'], // not a number: ignored, not counted as 0
    ]);

    $whole = stats($s)['leaf_whole'];

    expect($whole['count'])->toBe(3)
        ->and($whole['avg_area'])->toBe(20.0)
        ->and($whole['sd_area'])->toBe(10.0)          // sample SD of 10, 20, 30
        ->and($whole['min_area'])->toBe(10.0)
        ->and($whole['max_area'])->toBe(30.0)
        ->and($whole['avg_perimeter'])->toBe(8.0)
        ->and($whole['sd_perimeter'])->toBe(4.0)
        ->and($whole['avg_aspect_ratio'])->toBe(2.0)
        ->and($whole['sd_aspect_ratio'])->toBe(0.71)  // two values: 1.5 and 2.5
        ->and($whole['min_aspect_ratio'])->toBe(1.5)
        ->and($whole['max_aspect_ratio'])->toBe(2.5);
});

it('has no SD for a single measurement', function () {
    $whole = stats(measuredSpecies('Dipterocarpus alatus', [['type' => 'leaf_whole', 'area' => 12]]))['leaf_whole'];

    expect($whole['sd_area'])->toBeNull()->and($whole['min_area'])->toBe(12.0)->and($whole['max_area'])->toBe(12.0);
});

it('keeps only confirmed and edited measurements in verified-only mode, and defaults to everything but deleted', function () {
    $s = measuredSpecies('Dipterocarpus alatus', [
        ['type' => 'leaf_whole', 'area' => 10, 'status' => 'confirmed'],
        ['type' => 'leaf_whole', 'area' => 20, 'status' => 'edited'],
        ['type' => 'leaf_whole', 'area' => 30, 'status' => 'pending'],
        ['type' => 'leaf_whole', 'area' => 40, 'status' => 'deleted'],
        ['type' => 'leaf_whole', 'area' => 50, 'no_component' => true],   // no review record at all: not verified
    ]);

    expect(stats($s)['leaf_whole']['count'])->toBe(3 + 1)                 // confirmed, edited, pending, no component
        ->and(stats($s, true)['leaf_whole']['count'])->toBe(2)
        ->and(stats($s, true)['leaf_whole']['avg_area'])->toBe(15.0);

    // and through the pages: /species and /species/{id}
    $user = User::factory()->create(['role' => 'senior_botanist']);
    $plantId = $s['plant']->plant_id;

    $this->actingAs($user)->withoutVite()->get('/species')->assertInertia(fn ($page) => $page
        ->where('verifiedOnly', false)->where('species.0.measurements.leaf_whole.count', 4));
    $this->actingAs($user)->withoutVite()->get('/species?verified=1')->assertInertia(fn ($page) => $page
        ->where('verifiedOnly', true)->where('species.0.measurements.leaf_whole.count', 2));
    $this->actingAs($user)->withoutVite()->get("/species/{$plantId}")->assertInertia(fn ($page) => $page
        ->where('verifiedOnly', false)->where('measurementAverages.leaf_whole.count', 4));
    $this->actingAs($user)->withoutVite()->get("/species/{$plantId}?verified=1")->assertInertia(fn ($page) => $page
        ->where('verifiedOnly', true)->where('measurementAverages.leaf_whole.count', 2)
        ->has('herbariumSheets.0.measurements', 2));

    // the range filter obeys it too: the species only qualifies on its verified leaves
    $ranges = urlencode(json_encode(['leaf_whole' => ['avg_area' => ['min' => 14, 'max' => 16]]]));
    $this->actingAs($user)->withoutVite()->get("/species?verified=1&ranges={$ranges}")->assertInertia(fn ($page) => $page->has('species', 1));
    $this->actingAs($user)->withoutVite()->get("/species?ranges={$ranges}")->assertInertia(fn ($page) => $page->has('species', 0));
});

it('returns every leaf of a sheet, not one per type', function () {
    $s = measuredSpecies('Dipterocarpus alatus', [
        ['type' => 'leaf_whole', 'area' => 10],
        ['type' => 'leaf_whole', 'area' => 20],
        ['type' => 'leaf_partial', 'area' => 5],
    ]);

    $samples = (new PlantMeasurementAggregationService)->samplesBySheetIds([$s['sheet']->sheet_id])[$s['sheet']->sheet_id];

    expect($samples)->toHaveCount(3)
        ->and(array_column($samples, 'component_type'))->toBe(['leaf_partial', 'leaf_whole', 'leaf_whole'])
        ->and(array_column($samples, 'area'))->toBe([5.0, 10.0, 20.0])
        ->and($samples[1]['aspect_ratio'])->toBe(2.0);
});

it('lists a pipeline-digitised sheet (no institutions row) on the species page, with every measured leaf', function () {
    $s = measuredSpecies('Dipterocarpus borneensis', [
        ['type' => 'leaf_whole', 'area' => 10],
        ['type' => 'leaf_whole', 'area' => 20],
        ['type' => 'leaf_partial', 'area' => 5],
    ]);
    $s['sheet']->update(['institution_id' => null, 'institution_name' => 'Sarawak Forest Department']);
    $user = User::factory()->create(['role' => 'senior_botanist']);

    $this->actingAs($user)->withoutVite()->get("/species/{$s['plant']->plant_id}")->assertInertia(fn ($page) => $page
        ->has('herbariumSheets', 1)
        ->where('herbariumSheets.0.institution_name', 'Sarawak Forest Department')
        ->has('herbariumSheets.0.measurements', 3)
        ->where('herbariumSheets.0.measurements.0.component_type', 'leaf_partial'));
});
