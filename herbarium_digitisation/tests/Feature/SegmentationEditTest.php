<?php

use App\Models\ExtractJob;
use App\Models\ExtractJobComponent;
use App\Models\ExtractJobImage;
use App\Models\HerbariumSheets;
use App\Models\PlantMeasurement;
use App\Models\PlantSpecies;
use App\Models\User;
use App\Services\PlantMeasurementAggregationService;
use App\Services\ResultProcessingService;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;

function editJob(?User $owner, string $externalId = 'job-edit-001'): ExtractJob
{
    return ExtractJob::create([
        'external_job_id' => $externalId,
        'job_name' => 'Edit Run',
        'status' => 'completed',
        'iqc_status' => 'completed',
        'progress_step' => 'submitted',
        'user_id' => $owner?->user_id,
    ]);
}

/**
 * A reviewed-able sheet (1000 x 800, ruler 20 px/cm) with $leaves components that each have a
 * measurement row, in cm like HerbaScan writes them: 1200 px² = 3 cm², 140 px = 7 cm, 40 x 30 px.
 */
function editSheet(ExtractJob $job, string $filename = 'a.jpg', int $leaves = 2, array $attrs = []): ExtractJobImage
{
    $image = ExtractJobImage::create(array_merge([
        'job_id' => $job->job_id,
        'original_filename' => $filename,
        'stored_path' => "edit/{$job->external_job_id}/{$filename}",
        'accepted_for_submission' => true,
        'review_status' => 'pending',
        'px_per_cm' => 20.0,
        'px_per_cm_source' => 'ruler',
        'px_per_cm_detected' => 20.0,
        'analysis_width' => 1000,
        'analysis_height' => 800,
        'dropped_detections' => [],
        'components_imported_at' => now(),
    ], $attrs));

    for ($i = 0; $i < $leaves; $i++) {
        $hasScale = $image->px_per_cm !== null;
        $image->components()->create([
            'class_id' => 0,
            'class_name' => 'leaf_whole',
            'bbox_xyxy' => [10, 10, 50, 40],
            'polygon' => [[10, 10], [50, 10], [50, 40], [10, 40]],
            'segmentation_score' => 0.9,
            'area_px' => 1200.0, 'perimeter_px' => 140.0, 'long_px' => 40.0, 'short_px' => 30.0,
            'aspect_ratio' => 1.33,
            'area_cm2' => $hasScale ? 3.0 : null, 'perimeter_cm' => $hasScale ? 7.0 : null,
            'long_cm' => $hasScale ? 2.0 : null, 'short_cm' => $hasScale ? 1.5 : null,
            'leaf_name' => "{$filename}__leaf_{$i}",
        ]);
        PlantMeasurement::create([
            'job_id' => $job->job_id,
            'component_name' => "{$filename}__leaf_{$i}",
            'component_type' => 'leaf_whole',
            'area' => $hasScale ? 3.0 : 1200.0,
            'perimeter' => $hasScale ? 7.0 : 140.0,
            'bbox_min_long_side' => $hasScale ? 2.0 : 40.0,
            'bbox_min_short_side' => $hasScale ? 1.5 : 30.0,
            'aspect_ratio' => '1.33',
        ]);
    }

    return $image;
}

function sheetUrl(ExtractJob $job, ExtractJobImage $image, string $suffix = ''): string
{
    return "/api/segmentation-review/{$job->external_job_id}/images/{$image->image_id}{$suffix}";
}

function firstComponent(ExtractJobImage $image): ExtractJobComponent
{
    return $image->components()->orderBy('component_id')->first();
}

function measurementFor(ExtractJob $job, ExtractJobComponent $component): PlantMeasurement
{
    return PlantMeasurement::where('job_id', $job->job_id)->where('component_name', $component->leaf_name)->firstOrFail();
}

const MEASURE_RESPONSE = [
    'area_px' => 2000.0, 'perimeter_px' => 180.0, 'long_px' => 50.0, 'short_px' => 40.0,
    'aspect_ratio' => 1.25, 'rotate_angle' => 10.0,
    'area_cm2' => 5.0, 'perimeter_cm' => 9.0, 'long_cm' => 2.5, 'short_cm' => 2.0,
];

it('turns guests away from every edit route', function () {
    $job = editJob(User::factory()->create());
    $image = editSheet($job);
    $c = firstComponent($image)->component_id;

    $this->postJson(sheetUrl($job, $image, '/accept'))->assertUnauthorized();
    $this->postJson(sheetUrl($job, $image, '/reopen'))->assertUnauthorized();
    $this->deleteJson(sheetUrl($job, $image, "/components/{$c}"))->assertUnauthorized();
    $this->postJson(sheetUrl($job, $image, "/components/{$c}/restore"))->assertUnauthorized();
    $this->putJson(sheetUrl($job, $image, "/components/{$c}/polygon"))->assertUnauthorized();
    $this->putJson(sheetUrl($job, $image, '/scale'))->assertUnauthorized();
    $this->deleteJson(sheetUrl($job, $image, '/scale'))->assertUnauthorized();
    $this->getJson("/api/digitisation/jobs/{$job->external_job_id}/measurements.csv")->assertUnauthorized();
});

it('lets a senior botanist change any sheet and a junior only their own; admins none, on every edit endpoint', function (string $who, bool $allowed) {
    $owner = User::factory()->create(['role' => 'senior_botanist']);
    $job = editJob(str_starts_with($who, 'ownerless') ? null : $owner);
    $image = editSheet($job);
    $c = firstComponent($image)->component_id;
    Http::fake(['*/api/v1/measure' => Http::response(MEASURE_RESPONSE)]);

    $this->actingAs(match ($who) {
        'owner' => $owner,
        'admin', 'ownerless-admin' => User::factory()->create(['role' => 'admin']),
        'senior', 'ownerless-senior' => User::factory()->create(['role' => 'senior_botanist']),
        'other', 'ownerless' => User::factory()->create(['role' => 'junior_botanist']),
    });

    $square = [[100, 100], [200, 100], [200, 200], [100, 200]];
    $calls = [
        $this->postJson(sheetUrl($job, $image, '/accept')),
        $this->postJson(sheetUrl($job, $image, '/reopen')),
        $this->deleteJson(sheetUrl($job, $image, "/components/{$c}")),
        $this->postJson(sheetUrl($job, $image, "/components/{$c}/restore")),
        $this->putJson(sheetUrl($job, $image, "/components/{$c}/polygon"), ['polygon' => $square]),
        $this->putJson(sheetUrl($job, $image, '/scale'), ['px_per_cm' => 25]),
        $this->deleteJson(sheetUrl($job, $image, '/scale')),
    ];

    foreach ($calls as $response) {
        $allowed ? $response->assertOk() : $response->assertForbidden();
    }
})->with([
    'owner' => ['owner', true],
    'admin' => ['admin', false],
    'another senior botanist' => ['senior', true],
    'another junior botanist' => ['other', false],
    'ownerless job, junior' => ['ownerless', false],
    'ownerless job, senior' => ['ownerless-senior', true],
    'ownerless job, admin' => ['ownerless-admin', false],
]);

it('404s unknown jobs, sheets and components, and never reaches into another job', function () {
    $owner = User::factory()->create();
    $jobA = editJob($owner, 'job-a');
    $jobB = editJob($owner, 'job-b');
    $imageA = editSheet($jobA, 'a.jpg');
    $imageB = editSheet($jobB, 'b.jpg');
    $componentB = firstComponent($imageB);
    $this->actingAs($owner);

    // a component id that belongs to job B, asked for through job A's sheet
    $this->deleteJson(sheetUrl($jobA, $imageA, "/components/{$componentB->component_id}"))->assertNotFound();
    $this->postJson(sheetUrl($jobA, $imageA, "/components/{$componentB->component_id}/restore"))->assertNotFound();
    // a sheet of job B asked for through job A
    $this->postJson(sheetUrl($jobA, $imageB, '/accept'))->assertNotFound();
    $this->postJson('/api/segmentation-review/no-such-job/images/1/accept')->assertNotFound();
    $this->postJson(sheetUrl($jobA, $imageA, '/components/999999/restore'))->assertNotFound();

    expect($componentB->fresh()->status)->toBe('pending');

    // a sheet that never went through ingest has nothing to edit
    $bare = ExtractJobImage::create(['job_id' => $jobA->job_id, 'original_filename' => 'bare.jpg', 'stored_path' => 'x/bare.jpg']);
    $this->postJson(sheetUrl($jobA, $bare, '/accept'))->assertNotFound();
});

it('does not let a junior botanist reopen an accepted sheet, even on their own job', function () {
    $owner = User::factory()->create(['role' => 'junior_botanist']);
    $job = editJob($owner);
    $image = editSheet($job);
    $this->actingAs($owner);

    $this->postJson(sheetUrl($job, $image, '/accept'))->assertOk();
    $this->postJson(sheetUrl($job, $image, '/reopen'))->assertForbidden();

    expect($image->fresh()->review_status)->toBe('confirmed');
});

it('accepts a sheet without touching edited or deleted components, and reopens it again', function () {
    $owner = User::factory()->create(['role' => 'senior_botanist']);
    $job = editJob($owner);
    $image = editSheet($job, 'a.jpg', 4);
    [$pending, $edited, $deleted] = $image->components()->orderBy('component_id')->take(3)->get()->all();
    $edited->update(['status' => 'edited', 'source' => 'human']);
    $deleted->update(['status' => 'deleted']);
    $this->actingAs($owner);

    $this->postJson(sheetUrl($job, $image, '/accept'))
        ->assertOk()
        ->assertJsonPath('review_status', 'confirmed')
        ->assertJsonPath('reviewed_by', $owner->name);

    expect($pending->fresh()->status)->toBe('confirmed')
        ->and($edited->fresh()->status)->toBe('edited')
        ->and($deleted->fresh()->status)->toBe('deleted')
        ->and($image->fresh()->reviewed_by)->toBe($owner->user_id)
        ->and($image->fresh()->reviewed_at)->not->toBeNull();

    $this->postJson(sheetUrl($job, $image, '/reopen'))->assertOk()->assertJsonPath('review_status', 'pending');

    expect($pending->fresh()->status)->toBe('pending')
        ->and($edited->fresh()->status)->toBe('edited')
        ->and($deleted->fresh()->status)->toBe('deleted')
        ->and($image->fresh()->reviewed_by)->toBeNull();
});

it('deletes and restores a component without ever touching the measurement rows', function () {
    $owner = User::factory()->create();
    $job = editJob($owner);
    $image = editSheet($job);
    $component = firstComponent($image);
    $this->actingAs($owner);

    $this->deleteJson(sheetUrl($job, $image, "/components/{$component->component_id}"))->assertOk();
    expect($component->fresh()->status)->toBe('deleted')
        ->and(PlantMeasurement::where('job_id', $job->job_id)->count())->toBe(2);

    // the sheet counts only what is still in play
    $this->getJson("/api/segmentation-review/{$job->external_job_id}")->assertJsonPath('sheets.0.component_count', 1);

    $this->postJson(sheetUrl($job, $image, "/components/{$component->component_id}/restore"))->assertOk();
    expect($component->fresh()->status)->toBe('pending');

    // on a confirmed sheet a restored model component is confirmed too, so the two never disagree
    $image->update(['review_status' => 'confirmed']);
    $this->deleteJson(sheetUrl($job, $image, "/components/{$component->component_id}"));
    $this->postJson(sheetUrl($job, $image, "/components/{$component->component_id}/restore"))->assertOk();
    expect($component->fresh()->status)->toBe('confirmed')
        ->and($component->fresh()->reviewed_by)->toBe($owner->user_id);
    $image->update(['review_status' => 'pending']);

    // a hand-drawn outline comes back as edited, not pending
    $component->update(['source' => 'human', 'status' => 'edited']);
    $this->deleteJson(sheetUrl($job, $image, "/components/{$component->component_id}"));
    $this->postJson(sheetUrl($job, $image, "/components/{$component->component_id}/restore"))->assertOk();
    expect($component->fresh()->status)->toBe('edited');
});

it('hides a deleted component on read: results, species averages and the csv', function () {
    $owner = User::factory()->create();
    $job = editJob($owner);
    $image = editSheet($job, 'a.jpg', 3);
    $job->update(['callback_payload' => ['results_data' => [
        ['filename' => 'a.jpg'], ['filename' => 'b.jpg'], ['filename' => 'c.jpg'],
    ]]]);
    // rows are paired with results_data by position, so make each leaf identifiable by its source file
    $components = $image->components()->orderBy('component_id')->get();
    $middle = $components[1];

    $plant = PlantSpecies::create(['scientific_name' => 'Ficus testus']);
    HerbariumSheets::create(['plant_id' => $plant->plant_id, 'source_image_id' => $image->image_id, 'scientific_name' => 'Ficus testus']);
    PlantMeasurement::where('component_name', $middle->leaf_name)->update(['area' => 90.0]); // would drag the average up

    $service = new PlantMeasurementAggregationService;
    expect($service->averagesByPlantIds([$plant->plant_id])[$plant->plant_id]['leaf_whole']['count'])->toBe(3);

    $this->actingAs($owner)->deleteJson(sheetUrl($job, $image, "/components/{$middle->component_id}"))->assertOk();

    $averages = $service->averagesByPlantIds([$plant->plant_id])[$plant->plant_id]['leaf_whole'];
    expect($averages['count'])->toBe(2)
        ->and($averages['avg_area'])->toBe(3.0)
        ->and($service->globalBoundsByComponentType()['leaf_whole']['avg_area']['max'])->toBe(3.0);

    // the results page: the row is gone and the survivors still point at their own source file
    $rows = $this->getJson("/api/digitisation/jobs/{$job->external_job_id}/outputs")->assertOk()->json('measurements');
    expect(array_column($rows, 'component_name'))->toBe([$components[0]->leaf_name, $components[2]->leaf_name])
        ->and(array_column($rows, 'source_filename'))->toBe(['a.jpg', 'c.jpg']);

    $csv = $this->get("/api/digitisation/jobs/{$job->external_job_id}/measurements.csv")->assertOk()->streamedContent();
    expect($csv)->toContain($components[0]->leaf_name)
        ->and($csv)->not->toContain($middle->leaf_name);
});

it('keeps human edits when a completion callback is replayed or the csv is imported again', function () {
    $owner = User::factory()->create();
    $job = editJob($owner);
    $image = editSheet($job);
    $component = firstComponent($image);
    Http::fake(['*/api/v1/measure' => Http::response(MEASURE_RESPONSE)]);

    $this->actingAs($owner)
        ->putJson(sheetUrl($job, $image, "/components/{$component->component_id}/polygon"), ['polygon' => [[1, 1], [60, 1], [60, 50], [1, 50]]])
        ->assertOk();
    expect(measurementFor($job, $component)->area)->toBe(5.0);

    $service = app(ResultProcessingService::class);
    $replayed = [['component_name' => $component->leaf_name, 'component_type' => 'leaf_whole', 'area' => 3.0, 'perimeter' => 7.0]];

    expect($service->saveMeasurementsFromJson($job, $replayed))->toBe(0)
        ->and($service->saveToDatabase($job, [['record_index' => 1, 'data' => ['component_name' => 'x', 'area' => '1']]]))->toBe(0)
        ->and(measurementFor($job, $component)->area)->toBe(5.0)
        ->and(PlantMeasurement::where('job_id', $job->job_id)->count())->toBe(2);
});

it('still re-imports measurements for a job nobody has edited', function () {
    $job = editJob(User::factory()->create());
    editSheet($job);
    $service = app(ResultProcessingService::class);

    expect($job->hasReviewEdits())->toBeFalse()
        ->and($service->saveMeasurementsFromJson($job, [['component_name' => 'fresh', 'component_type' => 'leaf_whole', 'area' => 9.0]]))->toBe(1)
        ->and(PlantMeasurement::where('job_id', $job->job_id)->pluck('component_name')->all())->toBe(['fresh']);
});

it('measures a redrawn outline through Herbascan and updates the component and its row in place', function () {
    $owner = User::factory()->create();
    $job = editJob($owner);
    $image = editSheet($job);
    $component = firstComponent($image);
    $rowId = measurementFor($job, $component)->measurement_id;
    Http::fake(['*/api/v1/measure' => Http::response(MEASURE_RESPONSE)]);

    $polygon = [[100.123, 100], [200, 100], [200, 200.456], [100, 200]];
    $this->actingAs($owner)
        ->putJson(sheetUrl($job, $image, "/components/{$component->component_id}/polygon"), ['polygon' => $polygon])
        ->assertOk()
        ->assertJsonPath('components.0.status', 'edited')
        ->assertJsonPath('components.0.source', 'human');

    Http::assertSent(fn ($request) => str_ends_with($request->url(), '/api/v1/measure')
        && $request['px_per_cm'] == 20.0
        && $request['polygon'][0] === [100.12, 100.0]
        && $request->hasHeader('Authorization'));

    $component->refresh();
    expect($component->polygon[0])->toEqual([100.12, 100])
        ->and($component->area_px)->toBe(2000.0)
        ->and($component->area_cm2)->toBe(5.0)
        ->and($component->source)->toBe('human')
        ->and($component->status)->toBe('edited')
        ->and($component->reviewed_by)->toBe($owner->user_id);

    $row = measurementFor($job, $component);
    expect($row->measurement_id)->toBe($rowId)
        ->and($row->area)->toBe(5.0)
        ->and($row->perimeter)->toBe(9.0)
        ->and($row->bbox_min_long_side)->toBe(2.5)
        ->and($row->bbox_min_short_side)->toBe(2.0)
        ->and($row->aspect_ratio)->toBe('1.25')
        ->and(PlantMeasurement::where('job_id', $job->job_id)->count())->toBe(2);
});

it('writes pixels to the measurement row when the sheet has no scale', function () {
    $owner = User::factory()->create();
    $job = editJob($owner);
    $image = editSheet($job, 'a.jpg', 1, ['px_per_cm' => null, 'px_per_cm_source' => null, 'px_per_cm_detected' => null]);
    $component = firstComponent($image);
    Http::fake(['*/api/v1/measure' => Http::response(['area_px' => 2000.0, 'perimeter_px' => 180.0, 'long_px' => 50.0, 'short_px' => 40.0, 'aspect_ratio' => 1.25, 'rotate_angle' => 0.0])]);

    $this->actingAs($owner)
        ->putJson(sheetUrl($job, $image, "/components/{$component->component_id}/polygon"), ['polygon' => [[1, 1], [60, 1], [60, 50]]])
        ->assertOk();

    Http::assertSent(fn ($request) => ! array_key_exists('px_per_cm', $request->data()));
    expect(measurementFor($job, $component)->area)->toBe(2000.0)
        ->and(measurementFor($job, $component)->bbox_min_long_side)->toBe(50.0);
});

it('passes Herbascan\'s refusal of an outline on, in both of its shapes', function (mixed $detail, string $expected) {
    $owner = User::factory()->create();
    $job = editJob($owner);
    $image = editSheet($job);
    $component = firstComponent($image);
    Http::fake(['*/api/v1/measure' => Http::response(['detail' => $detail], 422)]);

    $this->actingAs($owner)
        ->putJson(sheetUrl($job, $image, "/components/{$component->component_id}/polygon"), ['polygon' => [[1, 1], [60, 1], [60, 50]]])
        ->assertStatus(422)
        ->assertJsonPath('message', $expected);

    expect($component->fresh()->status)->toBe('pending')
        ->and(measurementFor($job, $component)->area)->toBe(3.0);
})->with([
    'a string (self-intersection)' => ['Polygon is not a simple shape (Self-intersection). Redraw it.', 'Polygon is not a simple shape (Self-intersection). Redraw it.'],
    'a list (bad request shape)' => [[['loc' => ['body', 'polygon'], 'msg' => 'Value error, too many points']], 'Value error, too many points'],
]);

it('answers 502 and changes nothing when Herbascan is down or fails', function (Closure $fake) {
    $owner = User::factory()->create();
    $job = editJob($owner);
    $image = editSheet($job);
    $component = firstComponent($image);
    Http::fake(['*/api/v1/measure' => $fake]);

    $this->actingAs($owner)
        ->putJson(sheetUrl($job, $image, "/components/{$component->component_id}/polygon"), ['polygon' => [[1, 1], [60, 1], [60, 50]]])
        ->assertStatus(502);

    expect($component->fresh()->status)->toBe('pending');
})->with([
    'unreachable' => [fn () => throw new ConnectionException('refused')],
    'server error' => [fn () => Http::response('boom', 500)],
]);

it('refuses a bad outline before calling Herbascan', function (array $payload, ?array $sheetAttrs, bool $deleted) {
    $owner = User::factory()->create();
    $job = editJob($owner);
    $image = editSheet($job, 'a.jpg', 1, $sheetAttrs ?? []);
    $component = firstComponent($image);
    $deleted && $component->update(['status' => 'deleted']);
    Http::fake();

    $this->actingAs($owner)
        ->putJson(sheetUrl($job, $image, "/components/{$component->component_id}/polygon"), $payload)
        ->assertStatus(422);

    Http::assertNothingSent();
})->with([
    'two points' => [['polygon' => [[1, 1], [5, 5]]], null, false],
    'no polygon' => [[], null, false],
    'not numbers' => [['polygon' => [['a', 'b'], [1, 2], [3, 4]]], null, false],
    'a point with three coordinates' => [['polygon' => [[1, 2, 3], [1, 2], [3, 4]]], null, false],
    'outside the frame (x)' => [['polygon' => [[1, 1], [1001, 1], [5, 5]]], null, false],
    'outside the frame (negative)' => [['polygon' => [[-1, 1], [10, 1], [5, 5]]], null, false],
    'outside the frame (y)' => [['polygon' => [[1, 1], [10, 801], [5, 5]]], null, false],
    'over the point cap' => [['polygon' => array_map(fn ($i) => [$i % 900, intdiv($i, 900)], range(0, 2000))], null, false],
    'unknown frame' => [['polygon' => [[1, 1], [10, 1], [5, 5]]], ['analysis_width' => null, 'analysis_height' => null], false],
    'a deleted component' => [['polygon' => [[1, 1], [10, 1], [5, 5]]], null, true],
]);

it('rescales every component and measurement row of a sheet from the stored pixels', function () {
    $owner = User::factory()->create();
    $job = editJob($owner);
    $image = editSheet($job);
    $component = firstComponent($image);
    $this->actingAs($owner);

    $this->putJson(sheetUrl($job, $image, '/scale'), ['px_per_cm' => 40])
        ->assertOk()
        ->assertJsonPath('px_per_cm', 40)
        ->assertJsonPath('px_per_cm_source', 'manual')
        ->assertJsonPath('px_per_cm_detected', 20);

    $component->refresh();
    expect($component->area_cm2)->toBe(0.75)          // 1200 px² / 40²
        ->and($component->perimeter_cm)->toBe(3.5)    // 140 px / 40
        ->and($component->long_cm)->toBe(1.0)
        ->and($component->short_cm)->toBe(0.75)
        ->and($component->status)->toBe('pending');   // a scale change is not an outline edit

    $row = measurementFor($job, $component);
    expect($row->area)->toBe(0.75)
        ->and($row->bbox_min_long_side)->toBe(1.0)
        ->and(PlantMeasurement::where('job_id', $job->job_id)->count())->toBe(2)
        ->and($job->hasReviewEdits())->toBeTrue();

    // back to what the ruler gave
    $this->deleteJson(sheetUrl($job, $image, '/scale'))
        ->assertOk()
        ->assertJsonPath('px_per_cm', 20)
        ->assertJsonPath('px_per_cm_source', 'ruler');
    expect(measurementFor($job, $component)->area)->toBe(3.0)
        ->and($component->fresh()->area_cm2)->toBe(3.0)
        ->and($job->hasReviewEdits())->toBeFalse();
});

it('sets a scale on a sheet with no ruler, and reverting returns it to pixels', function () {
    $owner = User::factory()->create();
    $job = editJob($owner);
    $image = editSheet($job, 'a.jpg', 1, ['px_per_cm' => null, 'px_per_cm_source' => null, 'px_per_cm_detected' => null]);
    $component = firstComponent($image);
    $this->actingAs($owner);

    $this->putJson(sheetUrl($job, $image, '/scale'), ['px_per_cm' => 10])->assertOk();
    expect(measurementFor($job, $component)->area)->toBe(12.0);   // 1200 / 10²

    $this->deleteJson(sheetUrl($job, $image, '/scale'))->assertOk()->assertJsonPath('px_per_cm', null);
    expect(measurementFor($job, $component)->area)->toBe(1200.0)
        ->and($component->fresh()->area_cm2)->toBeNull()
        ->and($image->fresh()->px_per_cm_source)->toBeNull();
});

it('rejects an implausible scale', function (mixed $value) {
    $owner = User::factory()->create();
    $job = editJob($owner);
    $image = editSheet($job);

    $this->actingAs($owner)->putJson(sheetUrl($job, $image, '/scale'), ['px_per_cm' => $value])->assertStatus(422);

    expect($image->fresh()->px_per_cm)->toBe(20.0);
})->with(['zero' => 0, 'negative' => -5, 'text' => 'wide', 'enormous' => 100000, 'missing' => null]);

it('exports the measurements with a review status, deleted ones left out', function () {
    $owner = User::factory()->create();
    $job = editJob($owner);
    $image = editSheet($job, '=evil.jpg', 3);
    [$confirmed, $edited, $deleted] = $image->components()->orderBy('component_id')->get()->all();
    $confirmed->update(['status' => 'confirmed']);
    $edited->update(['status' => 'edited']);
    $deleted->update(['status' => 'deleted']);

    $response = $this->actingAs(User::factory()->create(['role' => 'senior_botanist']))   // reading is open to any signed-in user
        ->get("/api/digitisation/jobs/{$job->external_job_id}/measurements.csv")
        ->assertOk()
        ->assertHeader('content-type', 'text/csv; charset=UTF-8');

    $lines = array_map('str_getcsv', array_filter(explode("\n", $response->streamedContent())));
    expect($lines[0])->toContain('review_status', 'area', 'component_name')
        ->and($lines)->toHaveCount(3)   // header + the two that are not deleted
        ->and($lines[1][0])->toBe("'=evil.jpg__leaf_0")   // not readable as a formula
        ->and(end($lines[1]))->toBe('confirmed')
        ->and(end($lines[2]))->toBe('edited');

    $this->actingAs($owner)->get('/api/digitisation/jobs/no-such-job/measurements.csv')->assertNotFound();
});

it('marks an untouched row as unreviewed in the csv', function () {
    $job = editJob(User::factory()->create());
    editSheet($job, 'a.jpg', 1);

    $csv = $this->actingAs(User::factory()->create(['role' => 'senior_botanist']))
        ->get("/api/digitisation/jobs/{$job->external_job_id}/measurements.csv")
        ->streamedContent();

    expect($csv)->toContain(',unreviewed');
});
