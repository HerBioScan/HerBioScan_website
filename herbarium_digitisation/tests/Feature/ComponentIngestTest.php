<?php

use App\Models\ExtractJob;
use App\Models\ExtractJobComponent;
use App\Models\ExtractJobImage;
use App\Services\ComponentIngestService;
use Illuminate\Support\Facades\Http;

const COMPONENTS_BASE = 'http://herbascan.test/api/v1/jobs/job-comp-001/results/';

function componentsDoc(string $filename, ?array $components = null, array $extra = []): array
{
    return array_merge([
        'schema_version' => 1,
        'filename' => $filename,
        'width' => 1000,
        'height' => 800,
        'px_per_cm' => 20.0,
        'components' => $components ?? [
            [
                'class_id' => 0, 'class_name' => 'leaf_whole', 'bbox_xyxy' => [10, 10, 50, 40],
                'detector_score' => 0.81, 'segmentation_score' => 0.97,
                'polygon' => [[10, 10], [50, 10], [50, 40], [10, 40]],
                'leaf_name' => 'sheet__leaf_10-10-50-40',
                'area_px' => 1200.0, 'perimeter_px' => 140.0, 'long_px' => 40.0, 'short_px' => 30.0,
                'aspect_ratio' => 1.33, 'rotate_angle' => 0.0,
                'area_cm2' => 3.0, 'perimeter_cm' => 7.0, 'long_cm' => 2.0, 'short_cm' => 1.5,
            ],
            [
                'class_id' => 5, 'class_name' => 'flower_one', 'bbox_xyxy' => [60, 5, 90, 30],
                'detector_score' => 0.6, 'segmentation_score' => 0.9,
                'polygon' => [[60, 5], [90, 5], [90, 30]],
                'leaf_name' => null, 'area_px' => 375.0,
            ],
        ],
        'dropped' => [['class_id' => 1, 'class_name' => 'leaf_partial', 'bbox_xyxy' => [1, 2, 3, 4], 'detector_score' => 0.3, 'reason' => 'filtered_size']],
    ], $extra);
}

function ingestFixture(array $filenames = ['sheet.jpg']): array
{
    config()->set('services.herbascan.url', 'http://herbascan.test');
    config()->set('services.herbascan.callback_token', 'herbascan-test-secret');

    $job = ExtractJob::create([
        'external_job_id' => 'job-comp-001',
        'job_name' => 'Component Run',
        'status' => 'running',
    ]);

    $images = [];
    foreach ($filenames as $name) {
        $images[$name] = ExtractJobImage::create([
            'job_id' => $job->job_id,
            'original_filename' => $name,
            'stored_path' => "uploads/job-comp-001/{$name}",
            'accepted_for_submission' => true,
        ]);
    }

    return [$job, $images];
}

it('picks only Data/Components json files out of result_files', function () {
    expect(ComponentIngestService::componentFiles([
        'run/Data/Components/sheet.jpg.json',
        'run\\Data\\Components\\win.jpg.json',
        'run/Data/Measurements/batch_0000.json',
        'review/state.json',
        'run/Data/Components/readme.txt',
        'run/Segmentation/Leaves/sheet__leaf.jpg',
        42,
    ]))->toBe(['run/Data/Components/sheet.jpg.json', 'run\\Data\\Components\\win.jpg.json']);

    expect(ComponentIngestService::componentFiles(null))->toBe([]);
});

it('ingests components, sheet scale, frame size and dropped detections', function () {
    [$job, $images] = ingestFixture();
    Http::fake([COMPONENTS_BASE.'*' => Http::response(componentsDoc('sheet.jpg'))]);

    $summary = app(ComponentIngestService::class)->ingest($job, ['run/Data/Components/sheet.jpg.json']);

    expect($summary)->toBe(['images' => 1, 'components' => 2, 'skipped' => 0, 'failed' => 0]);

    $image = $images['sheet.jpg']->fresh();
    expect($image->review_status)->toBe('pending')
        ->and($image->px_per_cm)->toBe(20.0)
        ->and($image->px_per_cm_source)->toBe('ruler')
        ->and($image->px_per_cm_detected)->toBe(20.0)
        ->and([$image->analysis_width, $image->analysis_height])->toBe([1000, 800])
        ->and($image->dropped_detections[0]['reason'])->toBe('filtered_size')
        ->and($image->components_imported_at)->not->toBeNull();

    $leaf = ExtractJobComponent::where('image_id', $image->image_id)->where('class_id', 0)->firstOrFail();
    expect($leaf->status)->toBe('pending')
        ->and($leaf->source)->toBe('model')
        ->and($leaf->leaf_name)->toBe('sheet__leaf_10-10-50-40')
        ->and($leaf->polygon)->toBe([[10, 10], [50, 10], [50, 40], [10, 40]])
        ->and($leaf->bbox_xyxy)->toBe([10, 10, 50, 40])
        ->and($leaf->area_px)->toBe(1200.0)
        ->and($leaf->area_cm2)->toBe(3.0);

    $flower = ExtractJobComponent::where('image_id', $image->image_id)->where('class_id', 5)->firstOrFail();
    expect($flower->area_cm2)->toBeNull()->and($flower->leaf_name)->toBeNull();
});

it('stores a null scale when Herbascan found no ruler', function () {
    [$job, $images] = ingestFixture();
    Http::fake([COMPONENTS_BASE.'*' => Http::response(componentsDoc('sheet.jpg', null, ['px_per_cm' => null]))]);

    app(ComponentIngestService::class)->ingest($job, ['run/Data/Components/sheet.jpg.json']);

    $image = $images['sheet.jpg']->fresh();
    expect($image->px_per_cm)->toBeNull()->and($image->px_per_cm_source)->toBeNull();
});

it('is idempotent: a replay never duplicates components or resets review status', function () {
    [$job, $images] = ingestFixture();
    Http::fake([COMPONENTS_BASE.'*' => Http::response(componentsDoc('sheet.jpg'))]);
    $service = app(ComponentIngestService::class);

    $service->ingest($job, ['run/Data/Components/sheet.jpg.json']);

    $component = ExtractJobComponent::where('class_id', 0)->firstOrFail();
    $component->update(['status' => 'confirmed']);
    $images['sheet.jpg']->update(['px_per_cm' => 33.0, 'px_per_cm_source' => 'manual']);

    $again = $service->ingest($job, ['run/Data/Components/sheet.jpg.json']);

    expect($again)->toBe(['images' => 0, 'components' => 0, 'skipped' => 1, 'failed' => 0])
        ->and(ExtractJobComponent::count())->toBe(2)
        ->and($component->fresh()->status)->toBe('confirmed')
        ->and($images['sheet.jpg']->fresh()->px_per_cm)->toBe(33.0);
});

it('matches files to images by the filename inside the document, not the file name', function () {
    [$job, $images] = ingestFixture(['a.jpg', 'a.png']);
    Http::fake([
        COMPONENTS_BASE.'*a.jpg.json' => Http::response(componentsDoc('a.jpg', [componentsDoc('x')['components'][0]])),
        COMPONENTS_BASE.'*a.png.json' => Http::response(componentsDoc('a.png', [])),
    ]);

    $summary = app(ComponentIngestService::class)->ingest($job, [
        'run/Data/Components/a.jpg.json',
        'run/Data/Components/a.png.json',
    ]);

    expect($summary['images'])->toBe(2)
        ->and(ExtractJobComponent::where('image_id', $images['a.jpg']->image_id)->count())->toBe(1)
        ->and(ExtractJobComponent::where('image_id', $images['a.png']->image_id)->count())->toBe(0)
        ->and($images['a.png']->fresh()->review_status)->toBe('pending'); // reviewed-and-empty is still a sheet to look at
});

it('skips unknown sheets and invalid polygons, and counts unreadable files as failed', function () {
    [$job, $images] = ingestFixture();
    $twoPoints = ['class_id' => 0, 'polygon' => [[1, 1], [2, 2]]];
    Http::fake([
        COMPONENTS_BASE.'*ghost.jpg.json' => Http::response(componentsDoc('ghost.jpg')),
        COMPONENTS_BASE.'*sheet.jpg.json' => Http::response(componentsDoc('sheet.jpg', [$twoPoints, componentsDoc('x')['components'][0]])),
        COMPONENTS_BASE.'*broken.jpg.json' => Http::response('{not json', 200),
        COMPONENTS_BASE.'*gone.jpg.json' => Http::response('', 404),
    ]);

    $summary = app(ComponentIngestService::class)->ingest($job, [
        'run/Data/Components/ghost.jpg.json',
        'run/Data/Components/sheet.jpg.json',
        'run/Data/Components/broken.jpg.json',
        'run/Data/Components/gone.jpg.json',
    ]);

    expect($summary)->toBe(['images' => 1, 'components' => 1, 'skipped' => 1, 'failed' => 2]);
});

it('ingests from the herbascan completion callback and survives a replay', function () {
    [$job, $images] = ingestFixture();
    Http::fake([COMPONENTS_BASE.'*' => Http::response(componentsDoc('sheet.jpg'))]);

    $payload = [
        'status' => 'completed',
        'progress_step' => 'pipeline_completed',
        'result_files' => ['run/Data/Components/sheet.jpg.json', 'run/Data/Measurements/run_MEASUREMENTS.csv'],
        'results_data' => [['filename' => 'sheet.jpg', 'component_name' => 'sheet__leaf_10-10-50-40', 'area' => 3.0]],
    ];
    $headers = ['Authorization' => 'Bearer herbascan-test-secret'];

    $this->postJson('/api/internal/herbascan/jobs/job-comp-001/status', $payload, $headers)->assertOk();
    expect(ExtractJobComponent::count())->toBe(2)
        ->and($images['sheet.jpg']->fresh()->review_status)->toBe('pending');

    ExtractJobComponent::where('class_id', 0)->update(['status' => 'confirmed']);
    $this->postJson('/api/internal/herbascan/jobs/job-comp-001/status', $payload, $headers)->assertOk();

    expect(ExtractJobComponent::count())->toBe(2)
        ->and(ExtractJobComponent::where('class_id', 0)->value('status'))->toBe('confirmed');
});

it('resets a job\'s components so a retried herbascan run can ingest afresh', function () {
    [$job, $images] = ingestFixture();
    Http::fake([COMPONENTS_BASE.'*' => Http::response(componentsDoc('sheet.jpg'))]);
    app(ComponentIngestService::class)->ingest($job, ['run/Data/Components/sheet.jpg.json']);

    $job->resetSegmentationComponents();

    $image = $images['sheet.jpg']->fresh();
    expect(ExtractJobComponent::count())->toBe(0)
        ->and($image->components_imported_at)->toBeNull()
        ->and($image->review_status)->toBeNull()
        ->and($image->px_per_cm)->toBeNull();

    expect(app(ComponentIngestService::class)->ingest($job, ['run/Data/Components/sheet.jpg.json'])['images'])->toBe(1);
});
