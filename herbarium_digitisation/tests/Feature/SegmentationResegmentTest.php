<?php

use App\Jobs\ApplyResegmentResultJob;
use App\Jobs\SubmitResegmentJob;
use App\Models\ExtractJob;
use App\Models\ExtractJobComponent;
use App\Models\ExtractJobImage;
use App\Models\PlantMeasurement;
use App\Models\User;
use App\Services\HerbascanService;
use App\Services\SegmentationResegmentService;
use App\Services\UploadStorageService;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Http;

const RS_BASE = 'http://herbascan.test/api/v1/jobs/job-rs-001/results/';
const RS_FILE = 'resegment/req-1/resegment/Data/Components/a.jpg.json';

beforeEach(function () {
    config()->set('services.herbascan.url', 'http://herbascan.test');
    config()->set('services.herbascan.callback_token', 'herbascan-test-secret');
    config()->set('services.herbascan.api_key', 'api-key');
});

/** A completed job with one 1000 x 800 sheet (20 px/cm) carrying two measured leaves (rows in cm). */
function rsSheet(?User $owner = null, string $filename = 'a.jpg', ?ExtractJob $job = null, array $attrs = []): ExtractJobImage
{
    $job ??= ExtractJob::create([
        'external_job_id' => 'job-rs-001',
        'job_name' => 'Resegment Run',
        'status' => 'completed',
        'iqc_status' => 'completed',
        'progress_step' => 'submitted',
        'user_id' => $owner?->user_id,
    ]);

    $image = ExtractJobImage::create(array_merge([
        'job_id' => $job->job_id,
        'original_filename' => $filename,
        'stored_path' => "rs/{$job->external_job_id}/{$filename}",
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

    foreach ([0, 1] as $i) {
        $image->components()->create([
            'class_id' => 0, 'class_name' => 'leaf_whole',
            'bbox_xyxy' => [10 + $i * 100, 10, 50 + $i * 100, 40],
            'polygon' => [[10, 10], [50, 10], [50, 40], [10, 40]],
            'segmentation_score' => 0.9,
            'area_px' => 1200.0, 'perimeter_px' => 140.0, 'long_px' => 40.0, 'short_px' => 30.0, 'aspect_ratio' => 1.33,
            'area_cm2' => 3.0, 'perimeter_cm' => 7.0, 'long_cm' => 2.0, 'short_cm' => 1.5,
            'leaf_name' => "{$filename}__leaf_{$i}",
        ]);
        PlantMeasurement::create([
            'job_id' => $job->job_id, 'component_name' => "{$filename}__leaf_{$i}", 'component_type' => 'leaf_whole',
            'area' => 3.0, 'perimeter' => 7.0, 'bbox_min_long_side' => 2.0, 'bbox_min_short_side' => 1.5, 'aspect_ratio' => '1.33',
        ]);
    }

    return $image;
}

function rsFirst(ExtractJobImage $image): ExtractJobComponent
{
    return $image->components()->orderBy('component_id')->first();
}

function rsUrl(ExtractJobImage $image, string $suffix = ''): string
{
    return "/api/segmentation-review/job-rs-001/images/{$image->image_id}{$suffix}";
}

/** The sheet as if its boxes were already sent: in flight under request req-1. */
function rsInFlight(ExtractJobImage $image, array $boxes, array $attrs = []): ExtractJobImage
{
    $image->update(array_merge([
        'review_status' => 'resegmenting',
        'resegment_request_id' => 'req-1',
        'resegment_requested_at' => now(),
        'pending_boxes' => array_map(fn ($box) => $box + ['by' => User::query()->value('user_id')], $boxes),
    ], $attrs));

    return $image;
}

/** What Herbascan reports for one segmented box. */
function rsResult(int $classId, array $bbox, ?string $leafName, array $extra = []): array
{
    [$x1, $y1, $x2, $y2] = $bbox;

    return array_merge([
        'class_id' => $classId,
        'class_name' => [0 => 'leaf_whole', 1 => 'leaf_partial', 3 => 'seed_fruit_one', 5 => 'flower_one'][$classId],
        'bbox_xyxy' => $bbox,
        'detector_score' => 1.0, 'segmentation_score' => 0.95,
        'polygon' => [[$x1, $y1], [$x2, $y1], [$x2, $y2], [$x1, $y2]],
        'leaf_name' => $leafName,
        // 100 x 80 px: 8000 px², 360 px. The cm values are Herbascan's (its own ruler) and must be ignored.
        'area_px' => 8000.0, 'perimeter_px' => 360.0, 'long_px' => 100.0, 'short_px' => 80.0, 'aspect_ratio' => 1.25, 'rotate_angle' => 0.0,
        'area_cm2' => 999.0, 'perimeter_cm' => 999.0, 'long_cm' => 999.0, 'short_cm' => 999.0,
    ], $extra);
}

function rsDoc(array $components, array $dropped = [], array $extra = []): array
{
    return array_merge(['schema_version' => 1, 'filename' => 'a.jpg', 'width' => 1000, 'height' => 800, 'px_per_cm' => 20.0, 'components' => $components, 'dropped' => $dropped], $extra);
}

function rsApply(ExtractJob $job, array $doc, bool $succeeded = true, ?string $error = null, string $requestId = 'req-1'): void
{
    Http::fake([RS_BASE.'*' => Http::response($doc)]);
    app(SegmentationResegmentService::class)->apply($job, $requestId, $succeeded, [RS_FILE], $error);
}

// ── staging ───────────────────────────────────────────────────────────────────

it('turns guests and other users away from the box endpoints', function () {
    $image = rsSheet(User::factory()->create());
    $job = $image->job;

    $this->putJson(rsUrl($image, '/boxes'), ['boxes' => []])->assertUnauthorized();
    $this->postJson('/api/segmentation-review/job-rs-001/resegment')->assertUnauthorized();

    $this->actingAs(User::factory()->create());
    $this->putJson(rsUrl($image, '/boxes'), ['boxes' => []])->assertForbidden();
    $this->postJson('/api/segmentation-review/job-rs-001/resegment')->assertForbidden();
    expect($job->images()->first()->review_status)->toBe('pending');
});

it('stages a moved box without touching the component, and shows it on the sheet', function () {
    $owner = User::factory()->create();
    $image = rsSheet($owner);
    $component = rsFirst($image);

    $response = $this->actingAs($owner)->putJson(rsUrl($image, '/boxes'), [
        'boxes' => [['component_id' => $component->component_id, 'class_id' => 0, 'bbox' => [100.4, 100.6, 200, 180]]],
    ])->assertOk();

    $response->assertJsonPath('review_status', 'needs_resegment')
        ->assertJsonPath('pending_boxes.0.component_id', $component->component_id)
        ->assertJsonPath('pending_boxes.0.bbox', [100, 101, 200, 180]);
    expect($response->json('pending_boxes.0'))->not->toHaveKey('by')
        ->and($component->fresh()->bbox_xyxy)->toBe([10, 10, 50, 40])
        ->and($component->fresh()->status)->toBe('pending');
});

it('drops boxes that change nothing, and an empty list discards the staged ones', function () {
    $owner = User::factory()->create();
    $image = rsSheet($owner);
    $component = rsFirst($image);
    $this->actingAs($owner);

    // Same class, same box (within half a pixel): nothing to re-segment.
    $this->putJson(rsUrl($image, '/boxes'), [
        'boxes' => [['component_id' => $component->component_id, 'class_id' => 0, 'bbox' => [10.2, 10, 50, 40.4]]],
    ])->assertOk()->assertJsonPath('review_status', 'pending')->assertJsonPath('pending_boxes', []);

    $this->putJson(rsUrl($image, '/boxes'), ['boxes' => [['component_id' => null, 'class_id' => 5, 'bbox' => [300, 300, 400, 400]]]])
        ->assertJsonPath('review_status', 'needs_resegment');
    $this->putJson(rsUrl($image, '/boxes'), ['boxes' => []])
        ->assertOk()->assertJsonPath('review_status', 'pending')->assertJsonPath('pending_boxes', []);
});

it('rejects boxes that cannot be segmented', function (array $box) {
    $owner = User::factory()->create();
    $image = rsSheet($owner);
    $other = rsSheet($owner, 'b.jpg', $image->job);
    $deleted = $image->components()->create(['class_id' => 5, 'class_name' => 'flower_one', 'polygon' => [[1, 1], [2, 2], [3, 1]], 'status' => 'deleted']);
    $box = array_replace_recursive(['component_id' => null, 'class_id' => 0, 'bbox' => [100, 100, 200, 200]], $box);
    $box['component_id'] = match ($box['component_id']) {
        'other-sheet' => rsFirst($other)->component_id,
        'deleted' => $deleted->component_id,
        default => $box['component_id'],
    };

    $this->actingAs($owner)->putJson(rsUrl($image, '/boxes'), ['boxes' => [$box]])->assertStatus(422);
    expect($image->fresh()->review_status)->toBe('pending');
})->with([
    'unknown class' => [['class_id' => 11]],
    'too small' => [['bbox' => [10, 10, 14, 40]]],
    'outside the frame entirely' => [['bbox' => [1500, 100, 1600, 200]]],
    'component of another sheet' => [['component_id' => 'other-sheet']],
    'deleted component' => [['component_id' => 'deleted']],
    'missing coordinate' => [['bbox' => [1, 2, 3]]],
]);

it('clamps boxes to the analysed frame and refuses a component twice', function () {
    $owner = User::factory()->create();
    $image = rsSheet($owner);
    $c = rsFirst($image)->component_id;
    $this->actingAs($owner);

    $this->putJson(rsUrl($image, '/boxes'), ['boxes' => [['component_id' => null, 'class_id' => 5, 'bbox' => [-20, 700, 90, 900]]]])
        ->assertOk()->assertJsonPath('pending_boxes.0.bbox', [0, 700, 90, 800]);

    $this->putJson(rsUrl($image, '/boxes'), ['boxes' => [
        ['component_id' => $c, 'class_id' => 1, 'bbox' => [100, 100, 200, 200]],
        ['component_id' => $c, 'class_id' => 1, 'bbox' => [300, 100, 400, 200]],
    ]])->assertStatus(422);
});

it('refuses boxes on a sheet whose frame is unknown', function () {
    $owner = User::factory()->create();
    $image = rsSheet($owner, attrs: ['analysis_width' => null, 'analysis_height' => null]);

    $this->actingAs($owner)->putJson(rsUrl($image, '/boxes'), ['boxes' => [['component_id' => null, 'class_id' => 5, 'bbox' => [1, 1, 100, 100]]]])
        ->assertStatus(422);
});

it('cannot accept or reopen a sheet while box changes are waiting', function () {
    $owner = User::factory()->create(['role' => 'senior_botanist']);
    $image = rsSheet($owner);
    $this->actingAs($owner);
    $this->putJson(rsUrl($image, '/boxes'), ['boxes' => [['component_id' => null, 'class_id' => 5, 'bbox' => [300, 300, 400, 400]]]])->assertOk();

    $this->postJson(rsUrl($image, '/accept'))->assertStatus(422);
    $this->postJson(rsUrl($image, '/reopen'))->assertStatus(422);
    expect($image->fresh()->review_status)->toBe('needs_resegment');
});

// ── requesting ────────────────────────────────────────────────────────────────

it('sends every waiting sheet in one request and marks them as running', function () {
    Bus::fake([SubmitResegmentJob::class]);
    $owner = User::factory()->create();
    $a = rsSheet($owner);
    $b = rsSheet($owner, 'b.jpg', $a->job);
    $c = rsSheet($owner, 'c.jpg', $a->job); // nothing staged: left alone
    $this->actingAs($owner);
    foreach ([$a, $b] as $image) {
        $this->putJson(rsUrl($image, '/boxes'), ['boxes' => [['component_id' => null, 'class_id' => 5, 'bbox' => [300, 300, 400, 400]]]])->assertOk();
    }

    $response = $this->postJson('/api/segmentation-review/job-rs-001/resegment')->assertStatus(202);

    $requestId = $response->json('request_id');
    expect($response->json('sheets'))->toHaveCount(2)
        ->and($a->fresh()->review_status)->toBe('resegmenting')
        ->and($a->fresh()->resegment_request_id)->toBe($requestId)
        ->and($b->fresh()->resegment_request_id)->toBe($requestId)
        ->and($c->fresh()->review_status)->toBe('pending');
    Bus::assertDispatchedTimes(SubmitResegmentJob::class, 1);
});

it('can limit the request to some sheets, and has nothing to send otherwise', function () {
    Bus::fake([SubmitResegmentJob::class]);
    $owner = User::factory()->create();
    $a = rsSheet($owner);
    $b = rsSheet($owner, 'b.jpg', $a->job);
    $this->actingAs($owner);
    $this->postJson('/api/segmentation-review/job-rs-001/resegment')->assertStatus(422);

    foreach ([$a, $b] as $image) {
        $this->putJson(rsUrl($image, '/boxes'), ['boxes' => [['component_id' => null, 'class_id' => 5, 'bbox' => [300, 300, 400, 400]]]]);
    }
    $this->postJson('/api/segmentation-review/job-rs-001/resegment', ['image_ids' => [$b->image_id]])->assertStatus(202);

    expect($a->fresh()->review_status)->toBe('needs_resegment')
        ->and($b->fresh()->review_status)->toBe('resegmenting');
    // A sheet already running is not sent twice.
    $this->postJson('/api/segmentation-review/job-rs-001/resegment', ['image_ids' => [$b->image_id]])->assertStatus(422);
});

it('locks a sheet while its re-segmentation runs, and frees it when the request is lost', function () {
    $owner = User::factory()->create();
    $image = rsSheet($owner);
    $component = rsFirst($image);
    rsInFlight($image, [['component_id' => null, 'class_id' => 5, 'class_name' => null, 'bbox' => [300, 300, 400, 400]]]);
    $this->actingAs($owner);

    $this->postJson(rsUrl($image, '/accept'))->assertStatus(409);
    $this->deleteJson(rsUrl($image, "/components/{$component->component_id}"))->assertStatus(409);
    $this->putJson(rsUrl($image, '/boxes'), ['boxes' => []])->assertStatus(409);
    $this->getJson(rsUrl($image))->assertJsonPath('review_status', 'resegmenting');

    // Nothing came back for half an hour: show it as failed so the reviewer can go on.
    $image->update(['resegment_requested_at' => now()->subMinutes(ExtractJobImage::RESEGMENT_STALE_BASE_MINUTES + ExtractJobImage::RESEGMENT_STALE_PER_SHEET_MINUTES + 1)]);
    $this->getJson(rsUrl($image))
        ->assertJsonPath('review_status', 'needs_resegment')
        ->assertJsonPath('resegment_error', 'The re-segmentation did not report back. Try again.');
    $this->putJson(rsUrl($image, '/boxes'), ['boxes' => []])->assertOk()->assertJsonPath('review_status', 'pending');
});

it('uploads the sheets and boxes to Herbascan, and reports a refusal on the sheet', function () {
    $owner = User::factory()->create();
    $image = rsSheet($owner);
    $path = app(UploadStorageService::class)->absolutePath($image->stored_path);
    @mkdir(dirname($path), 0777, true);
    file_put_contents($path, 'fake-image');

    try {
        rsInFlight($image, [['component_id' => null, 'class_id' => 5, 'bbox' => [300.5, 300, 400, 400]]]);
        Http::fake(['*/api/v1/digitisation/job-rs-001/resegment' => Http::sequence()
            ->push(['status' => 'accepted'], 202)
            ->push('bad boxes', 422)]);

        (new SubmitResegmentJob($image->job_id, 'req-1'))->handle(app(HerbascanService::class), app(SegmentationResegmentService::class));

        Http::assertSent(function (Request $request) {
            // A multipart body arrives as a list of {name, contents, filename?} parts.
            $part = fn (string $name) => collect($request->data())->firstWhere('name', $name);

            return str_ends_with($request->url(), '/api/v1/digitisation/job-rs-001/resegment')
                && $request->hasHeader('Authorization', 'Bearer api-key')
                && $part('request_id')['contents'] === 'req-1'
                && json_decode($part('boxes')['contents'], true) === ['a.jpg' => [['class_id' => 5, 'x1' => 300.5, 'y1' => 300, 'x2' => 400, 'y2' => 400]]]
                && $part('files')['filename'] === 'a.jpg';
        });
        expect($image->fresh()->review_status)->toBe('resegmenting');

        (new SubmitResegmentJob($image->job_id, 'req-1'))->handle(app(HerbascanService::class), app(SegmentationResegmentService::class));

        $image = $image->fresh();
        expect($image->review_status)->toBe('needs_resegment')
            ->and($image->resegment_error)->toContain('could not start')->toContain('bad boxes')
            ->and($image->pending_boxes)->toHaveCount(1); // still staged, to try again
    } finally {
        @unlink($path);
    }
});

it('does not submit a request that was superseded', function () {
    $image = rsSheet(User::factory()->create());
    rsInFlight($image, [['component_id' => null, 'class_id' => 5, 'bbox' => [300, 300, 400, 400]]], ['resegment_request_id' => 'req-2']);
    Http::fake();

    (new SubmitResegmentJob($image->job_id, 'req-1'))->handle(app(HerbascanService::class), app(SegmentationResegmentService::class));

    Http::assertNothingSent();
});

// ── the callback ──────────────────────────────────────────────────────────────

it('queues the merge from the callback, keeping only components files, and needs the token', function () {
    Bus::fake([ApplyResegmentResultJob::class]);
    rsSheet();
    $payload = [
        'request_id' => 'req-1', 'status' => 'completed',
        'result_files' => [RS_FILE, 'resegment/req-1/resegment/Data/Measurements/run_MEASUREMENTS.csv'],
    ];

    $this->postJson('/api/internal/herbascan/jobs/job-rs-001/resegment', $payload)->assertUnauthorized();
    Bus::assertNothingDispatched();

    $this->postJson('/api/internal/herbascan/jobs/job-rs-001/resegment', $payload, ['Authorization' => 'Bearer herbascan-test-secret'])
        ->assertStatus(202);
    Bus::assertDispatched(ApplyResegmentResultJob::class);

    $this->postJson('/api/internal/herbascan/jobs/ghost/resegment', $payload, ['Authorization' => 'Bearer herbascan-test-secret'])->assertOk();
    $this->postJson('/api/internal/herbascan/jobs/job-rs-001/resegment', ['request_id' => 'r', 'status' => 'running'], ['Authorization' => 'Bearer herbascan-test-secret'])
        ->assertStatus(422);
    Bus::assertDispatchedTimes(ApplyResegmentResultJob::class, 1);
});

it('never moves the job itself: a re-segment callback leaves status and measurements alone', function () {
    $image = rsSheet();
    rsInFlight($image, [['component_id' => rsFirst($image)->component_id, 'class_id' => 0, 'bbox' => [100, 100, 200, 180]]]);
    Http::fake([RS_BASE.'*' => Http::response(rsDoc([rsResult(0, [100, 100, 200, 180], 'a.jpg__leaf_100-100-200-180')]))]);

    $this->postJson('/api/internal/herbascan/jobs/job-rs-001/resegment', [
        'request_id' => 'req-1', 'status' => 'completed', 'result_files' => [RS_FILE],
    ], ['Authorization' => 'Bearer herbascan-test-secret'])->assertStatus(202); // queue is sync in tests

    expect($image->job->fresh()->status)->toBe('completed')
        ->and($image->fresh()->review_status)->toBe('pending')
        ->and(PlantMeasurement::where('job_id', $image->job_id)->count())->toBe(2);
});

// ── the merge ─────────────────────────────────────────────────────────────────

it('replaces a moved leaf in place and recomputes its row from pixels and the sheet scale', function () {
    $image = rsSheet(User::factory()->create());
    [$moved, $untouched] = $image->components()->orderBy('component_id')->get();
    $row = PlantMeasurement::where('component_name', $moved->leaf_name)->firstOrFail();
    $untouchedBefore = $untouched->fresh()->toArray();
    rsInFlight($image, [['component_id' => $moved->component_id, 'class_id' => 0, 'bbox' => [100, 100, 200, 180]]]);

    rsApply($image->job, rsDoc([rsResult(0, [100, 100, 200, 180], 'a.jpg__leaf_100-100-200-180')]));

    $moved = $moved->fresh();
    expect($moved->bbox_xyxy)->toBe([100, 100, 200, 180])
        ->and($moved->polygon)->toBe([[100, 100], [200, 100], [200, 180], [100, 180]])
        ->and($moved->leaf_name)->toBe('a.jpg__leaf_100-100-200-180')
        ->and($moved->source)->toBe('human')->and($moved->status)->toBe('edited')
        ->and($moved->reviewed_by)->not->toBeNull()
        ->and($moved->area_px)->toBe(8000.0)
        ->and($moved->area_cm2)->toBe(20.0)       // 8000 / 20², not Herbascan's 999
        ->and($moved->long_cm)->toBe(5.0);

    $row = $row->fresh();
    expect(PlantMeasurement::where('job_id', $image->job_id)->count())->toBe(2)   // updated in place
        ->and($row->component_name)->toBe('a.jpg__leaf_100-100-200-180')
        ->and($row->area)->toBe(20.0)->and($row->perimeter)->toBe(18.0)
        ->and($row->bbox_min_long_side)->toBe(5.0)->and($row->bbox_min_short_side)->toBe(4.0);

    expect($untouched->fresh()->toArray())->toBe($untouchedBefore);                 // never re-run, never changed

    $image = $image->fresh();
    expect($image->review_status)->toBe('pending')
        ->and($image->pending_boxes)->toBeNull()
        ->and($image->resegment_request_id)->toBeNull();
});

it('follows a scale the reviewer set by hand, not the one Herbascan found', function () {
    $image = rsSheet(User::factory()->create(), attrs: ['px_per_cm' => 40.0, 'px_per_cm_source' => 'manual']);
    rsInFlight($image, [['component_id' => rsFirst($image)->component_id, 'class_id' => 0, 'bbox' => [100, 100, 200, 180]]]);

    rsApply($image->job, rsDoc([rsResult(0, [100, 100, 200, 180], 'a.jpg__leaf_100-100-200-180')], extra: ['px_per_cm' => 20.0]));

    expect(rsFirst($image)->area_cm2)->toBe(5.0)    // 8000 / 40²
        ->and($image->fresh()->px_per_cm)->toBe(40.0);
});

it('measures in pixels on a sheet without a scale', function () {
    $image = rsSheet(User::factory()->create(), attrs: ['px_per_cm' => null, 'px_per_cm_source' => null]);
    rsInFlight($image, [['component_id' => rsFirst($image)->component_id, 'class_id' => 0, 'bbox' => [100, 100, 200, 180]]]);

    rsApply($image->job, rsDoc([rsResult(0, [100, 100, 200, 180], 'a.jpg__leaf_100-100-200-180')]));

    expect(rsFirst($image)->area_cm2)->toBeNull()
        ->and(PlantMeasurement::where('component_name', 'a.jpg__leaf_100-100-200-180')->value('area'))->toBe(8000.0);
});

it('appends a row for a new leaf and none for a new flower', function () {
    $image = rsSheet(User::factory()->create());
    rsInFlight($image, [
        ['component_id' => null, 'class_id' => 1, 'bbox' => [300, 300, 400, 380]],
        ['component_id' => null, 'class_id' => 5, 'bbox' => [500, 300, 600, 380]],
    ]);

    rsApply($image->job, rsDoc([
        rsResult(1, [300, 300, 400, 380], 'a.jpg__leaf_300-300-400-380'),
        rsResult(5, [500, 300, 600, 380], null),
    ]));

    $leaf = $image->components()->where('class_id', 1)->firstOrFail();
    expect($image->components()->count())->toBe(4)
        ->and($leaf->source)->toBe('human')->and($leaf->status)->toBe('edited')
        ->and($image->components()->where('class_id', 5)->value('leaf_name'))->toBeNull()
        ->and(PlantMeasurement::where('job_id', $image->job_id)->count())->toBe(3);
    $row = PlantMeasurement::where('component_name', 'a.jpg__leaf_300-300-400-380')->firstOrFail();
    expect($row->component_type)->toBe('leaf_partial')->and($row->area)->toBe(20.0);
});

it('reclassifies between leaf classes in place, keeping the row', function () {
    $image = rsSheet(User::factory()->create());
    $component = rsFirst($image);
    $row = PlantMeasurement::where('component_name', $component->leaf_name)->firstOrFail();
    rsInFlight($image, [['component_id' => $component->component_id, 'class_id' => 1, 'bbox' => [10, 10, 50, 40]]]);

    rsApply($image->job, rsDoc([rsResult(1, [10, 10, 50, 40], $component->leaf_name)]));

    expect($component->fresh()->class_name)->toBe('leaf_partial')
        ->and($row->fresh()->component_type)->toBe('leaf_partial')
        ->and(PlantMeasurement::where('job_id', $image->job_id)->count())->toBe(2);
});

it('retires a leaf that becomes a non-leaf, hiding its row without deleting it', function () {
    $image = rsSheet(User::factory()->create());
    $component = rsFirst($image);
    rsInFlight($image, [['component_id' => $component->component_id, 'class_id' => 3, 'bbox' => [10, 10, 50, 40]]]);

    rsApply($image->job, rsDoc([rsResult(3, [10, 10, 50, 40], null)]));

    expect($component->fresh()->status)->toBe('deleted')
        ->and($component->fresh()->leaf_name)->toBe('a.jpg__leaf_0')                 // keeps the key that hides the row
        ->and($image->components()->where('class_id', 3)->firstOrFail()->leaf_name)->toBeNull()
        ->and(PlantMeasurement::where('job_id', $image->job_id)->count())->toBe(2)   // never deleted
        ->and(PlantMeasurement::withoutDeletedComponents(PlantMeasurement::where('job_id', $image->job_id))->count())->toBe(1);
});

it('gives a row to a non-leaf that is reclassified as a leaf', function () {
    $image = rsSheet(User::factory()->create());
    $flower = $image->components()->create(['class_id' => 5, 'class_name' => 'flower_one', 'bbox_xyxy' => [500, 300, 600, 380], 'polygon' => [[500, 300], [600, 300], [600, 380]]]);
    rsInFlight($image, [['component_id' => $flower->component_id, 'class_id' => 0, 'bbox' => [500, 300, 600, 380]]]);

    rsApply($image->job, rsDoc([rsResult(0, [500, 300, 600, 380], 'a.jpg__leaf_500-300-600-380')]));

    expect($flower->fresh()->class_id)->toBe(0)
        ->and($flower->fresh()->leaf_name)->toBe('a.jpg__leaf_500-300-600-380')
        ->and(PlantMeasurement::where('job_id', $image->job_id)->count())->toBe(3);
});

it('leaves a box SAM could not segment as it was, and marks it as having no mask', function () {
    $image = rsSheet(User::factory()->create());
    $component = rsFirst($image);
    $before = $component->fresh()->toArray();
    rsInFlight($image, [
        ['component_id' => $component->component_id, 'class_id' => 0, 'bbox' => [100, 100, 200, 180]],
        ['component_id' => null, 'class_id' => 5, 'bbox' => [500, 300, 600, 380]],
    ]);

    rsApply($image->job, rsDoc(
        [rsResult(5, [500, 300, 600, 380], null)],
        [['class_id' => 0, 'bbox_xyxy' => [100, 100, 200, 180], 'reason' => 'sam_failed']],
    ));

    $image = $image->fresh();
    expect($component->fresh()->toArray())->toBe($before)
        ->and($image->components()->where('class_id', 5)->count())->toBe(1)
        ->and($image->dropped_detections)->toHaveCount(1)
        ->and($image->dropped_detections[0]['reason'])->toBe('sam_failed')
        ->and($image->dropped_detections[0]['bbox_xyxy'])->toBe([100, 100, 200, 180])
        ->and($image->review_status)->toBe('pending');
});

it('stops listing a missed detection once a box covers it', function () {
    $image = rsSheet(User::factory()->create(), attrs: ['dropped_detections' => [
        ['class_id' => 0, 'bbox_xyxy' => [300, 300, 400, 380], 'reason' => 'filtered_size'],
        ['class_id' => 0, 'bbox_xyxy' => [700, 600, 790, 700], 'reason' => 'filtered_size'],
    ]]);
    rsInFlight($image, [['component_id' => null, 'class_id' => 0, 'bbox' => [305, 300, 400, 385]]]);

    rsApply($image->job, rsDoc([rsResult(0, [305, 300, 400, 385], 'a.jpg__leaf_305-300-400-385')]));

    expect($image->fresh()->dropped_detections)->toHaveCount(1)
        ->and($image->fresh()->dropped_detections[0]['bbox_xyxy'])->toBe([700, 600, 790, 700]);
});

it('matches a result to the box it was sent for by class and overlap', function () {
    $image = rsSheet(User::factory()->create());
    rsInFlight($image, [['component_id' => null, 'class_id' => 5, 'bbox' => [500, 300, 600, 380]]]);

    // Same place but another class, and the right class somewhere else: neither is this box's result.
    rsApply($image->job, rsDoc([
        rsResult(3, [500, 300, 600, 380], null),
        rsResult(5, [100, 600, 200, 700], null),
    ]));

    expect($image->components()->count())->toBe(2)
        ->and($image->fresh()->dropped_detections[0]['reason'])->toBe('resegment_failed');
});

it('keeps a component deleted while its box was out being re-segmented', function () {
    $image = rsSheet(User::factory()->create());
    $component = rsFirst($image);
    rsInFlight($image, [['component_id' => $component->component_id, 'class_id' => 0, 'bbox' => [100, 100, 200, 180]]]);
    $component->update(['status' => 'deleted']);

    rsApply($image->job, rsDoc([rsResult(0, [100, 100, 200, 180], 'a.jpg__leaf_100-100-200-180')]));

    expect($component->fresh()->status)->toBe('deleted')
        ->and($component->fresh()->bbox_xyxy)->toBe([10, 10, 50, 40])
        ->and($image->components()->count())->toBe(2)
        ->and($image->fresh()->review_status)->toBe('pending');
});

it('refuses a result analysed at another size, changing nothing', function () {
    $image = rsSheet(User::factory()->create());
    $component = rsFirst($image);
    rsInFlight($image, [['component_id' => $component->component_id, 'class_id' => 0, 'bbox' => [100, 100, 200, 180]]]);

    rsApply($image->job, rsDoc([rsResult(0, [100, 100, 200, 180], 'x')], extra: ['width' => 800, 'height' => 1000]));

    $image = $image->fresh();
    expect($image->review_status)->toBe('needs_resegment')
        ->and($image->resegment_error)->toContain('different size')
        ->and($image->pending_boxes)->toHaveCount(1)
        ->and($component->fresh()->bbox_xyxy)->toBe([10, 10, 50, 40]);
});

it('puts every sheet of a failed request back with the reason and its boxes still staged', function () {
    $image = rsSheet(User::factory()->create());
    rsInFlight($image, [['component_id' => null, 'class_id' => 5, 'bbox' => [500, 300, 600, 380]]]);
    Http::fake();

    app(SegmentationResegmentService::class)->apply($image->job, 'req-1', false, [], 'Pipeline process terminated unexpectedly');

    $image = $image->fresh();
    expect($image->review_status)->toBe('needs_resegment')
        ->and($image->resegment_error)->toBe('Pipeline process terminated unexpectedly')
        ->and($image->pending_boxes)->toHaveCount(1)
        ->and($image->components()->count())->toBe(2);
    Http::assertNothingSent();
});

it('merges each sheet of a multi-sheet request on its own', function () {
    $a = rsSheet(User::factory()->create());
    $b = rsSheet(null, 'b.jpg', $a->job);
    foreach ([$a, $b] as $image) {
        rsInFlight($image, [['component_id' => null, 'class_id' => 5, 'bbox' => [500, 300, 600, 380]]]);
    }

    // Herbascan only returned sheet a.
    rsApply($a->job, rsDoc([rsResult(5, [500, 300, 600, 380], null)]));

    expect($a->fresh()->review_status)->toBe('pending')
        ->and($a->components()->count())->toBe(3)
        ->and($b->fresh()->review_status)->toBe('needs_resegment')
        ->and($b->fresh()->resegment_error)->toContain('no result')
        ->and($b->components()->count())->toBe(2);
});

it('ignores a replayed or stale callback', function () {
    $image = rsSheet(User::factory()->create());
    rsInFlight($image, [['component_id' => null, 'class_id' => 5, 'bbox' => [500, 300, 600, 380]]]);
    $doc = rsDoc([rsResult(5, [500, 300, 600, 380], null)]);

    rsApply($image->job, $doc);
    rsApply($image->job, $doc);                                  // replay: the sheet no longer carries req-1
    expect($image->components()->count())->toBe(3);

    rsInFlight($image->fresh(), [['component_id' => null, 'class_id' => 5, 'bbox' => [500, 500, 600, 580]]], ['resegment_request_id' => 'req-2']);
    rsApply($image->job, rsDoc([rsResult(5, [500, 500, 600, 580], null)]));   // old request id
    expect($image->components()->count())->toBe(3)
        ->and($image->fresh()->review_status)->toBe('resegmenting');
});

it('counts staged and running boxes as review edits, so a re-import cannot wipe them', function () {
    $image = rsSheet(User::factory()->create());
    expect($image->job->hasReviewEdits())->toBeFalse();

    $image->update(['review_status' => 'needs_resegment']);
    expect($image->job->hasReviewEdits())->toBeTrue();
});

it('clears staged boxes when a failed job is retried from scratch', function () {
    $image = rsSheet(User::factory()->create());
    rsInFlight($image, [['component_id' => null, 'class_id' => 5, 'bbox' => [500, 300, 600, 380]]]);

    $image->job->resetSegmentationComponents();

    $image = $image->fresh();
    expect($image->pending_boxes)->toBeNull()->and($image->resegment_request_id)->toBeNull()->and($image->review_status)->toBeNull();
});

it('exposes the staged boxes and the class list to the review page', function () {
    $owner = User::factory()->create();
    $image = rsSheet($owner);
    rsInFlight($image, [['component_id' => null, 'class_id' => 5, 'bbox' => [500, 300, 600, 380]]], ['review_status' => 'needs_resegment', 'resegment_request_id' => null, 'resegment_requested_at' => null, 'resegment_error' => 'HerbaScan could not be reached']);
    $this->actingAs($owner);

    $this->getJson('/api/segmentation-review/job-rs-001')
        ->assertOk()
        ->assertJsonPath('plant_classes.5.name', 'flower_one')
        ->assertJsonPath('sheets.0.review_status', 'needs_resegment')
        ->assertJsonPath('sheets.0.resegment_error', 'HerbaScan could not be reached')
        ->assertJsonPath('sheets.0.pending_boxes.0.class_id', 5);
});

it('still counts a sheet with box changes as unreviewed on the results page and the jobs list', function () {
    $owner = User::factory()->create();
    $a = rsSheet($owner);
    rsSheet($owner, 'b.jpg', $a->job, ['review_status' => 'needs_resegment']);
    rsSheet($owner, 'c.jpg', $a->job, ['review_status' => 'resegmenting']);
    rsSheet($owner, 'd.jpg', $a->job, ['review_status' => 'confirmed']);
    $this->actingAs($owner);

    $this->getJson('/api/digitisation/jobs/job-rs-001/outputs')
        ->assertOk()
        ->assertJsonPath('segmentation_review.sheets_total', 4)
        ->assertJsonPath('segmentation_review.sheets_unreviewed', 3);
    $item = collect($this->getJson('/api/digitisation/jobs')->assertOk()->json('data'))->firstWhere('job_id', 'job-rs-001');
    expect($item['segmentation_unreviewed_count'])->toBe(3);
});

it('gives a row appended by a re-segment the sheet of its component, so the per-sheet results show it', function () {
    $owner = User::factory()->create();
    $a = rsSheet($owner);
    $b = rsSheet($owner, 'b.jpg', $a->job);
    // What HerbaScan reported for the original four rows, in measurement order.
    $a->job->update(['callback_payload' => ['results_data' => [
        ['filename' => 'a.jpg'], ['filename' => 'a.jpg'], ['filename' => 'b.jpg'], ['filename' => 'b.jpg'],
    ]]]);
    rsInFlight($b, [['component_id' => null, 'class_id' => 0, 'bbox' => [300, 300, 400, 380]]]);

    rsApply($b->job, rsDoc([rsResult(0, [300, 300, 400, 380], 'b.jpg__leaf_300-300-400-380')], extra: ['filename' => 'b.jpg']));

    $rows = collect($this->actingAs($owner)->getJson('/api/digitisation/jobs/job-rs-001/outputs')->assertOk()->json('measurements'));
    expect($rows)->toHaveCount(5)
        ->and($rows->pluck('source_filename')->all())->toBe(['a.jpg', 'a.jpg', 'b.jpg', 'b.jpg', 'b.jpg'])
        ->and($rows->last()['component_name'])->toBe('b.jpg__leaf_300-300-400-380');
});

it('waits longer for a bigger request before treating it as lost', function () {
    $owner = User::factory()->create();
    $first = rsSheet($owner);
    $sheets = [$first];
    foreach (range(2, 20) as $i) {
        $sheets[] = rsSheet($owner, "s{$i}.jpg", $first->job);
    }
    $late = now()->subMinutes(ExtractJobImage::RESEGMENT_STALE_BASE_MINUTES + ExtractJobImage::RESEGMENT_STALE_PER_SHEET_MINUTES + 1);

    // One sheet in flight for that long is lost...
    rsInFlight($first, [['component_id' => null, 'class_id' => 5, 'bbox' => [300, 300, 400, 400]]], ['resegment_requested_at' => $late]);
    expect($first->fresh()->isResegmenting())->toBeFalse();

    // ...but the same age is still fine for a request of twenty sheets.
    foreach ($sheets as $sheet) {
        rsInFlight($sheet, [['component_id' => null, 'class_id' => 5, 'bbox' => [300, 300, 400, 400]]], ['resegment_requested_at' => $late]);
    }
    expect($first->fresh()->isResegmenting())->toBeTrue();
});

it('frees the sheets when the merge job runs out of tries', function () {
    $image = rsSheet(User::factory()->create());
    rsInFlight($image, [['component_id' => null, 'class_id' => 5, 'bbox' => [300, 300, 400, 400]]]);

    (new ApplyResegmentResultJob($image->job_id, 'req-1', true, [RS_FILE], null))->failed(new RuntimeException('download failed'));

    $image = $image->fresh();
    expect($image->review_status)->toBe('needs_resegment')
        ->and($image->resegment_error)->toContain('could not be fetched')
        ->and($image->pending_boxes)->toHaveCount(1);
});
