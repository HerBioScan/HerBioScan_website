<?php

use App\Models\ExtractJob;
use App\Models\ExtractJobComponent;
use App\Models\ExtractJobImage;
use App\Models\HerbariumSheets;
use App\Models\PlantMeasurement;
use App\Models\PlantSpecies;
use App\Models\User;
use Illuminate\Support\Facades\File;

function reviewJob(?User $owner, string $externalId = 'job-review-001'): ExtractJob
{
    return ExtractJob::create([
        'external_job_id' => $externalId,
        'job_name' => 'Review Run',
        'status' => 'completed',
        'iqc_status' => 'completed',
        'progress_step' => 'submitted',
        'user_id' => $owner?->user_id,
    ]);
}

/** A sheet that has been through component ingest. */
function reviewSheet(ExtractJob $job, string $filename, array $scores, array $attrs = []): ExtractJobImage
{
    $image = ExtractJobImage::create(array_merge([
        'job_id' => $job->job_id,
        'original_filename' => $filename,
        'stored_path' => "review/{$job->external_job_id}/{$filename}",
        'accepted_for_submission' => true,
        'review_status' => 'pending',
        'px_per_cm' => 20.0,
        'px_per_cm_source' => 'ruler',
        'analysis_width' => 1000,
        'analysis_height' => 800,
        'dropped_detections' => [],
        'components_imported_at' => now(),
    ], $attrs));

    foreach ($scores as $i => $score) {
        $image->components()->create([
            'class_id' => 0,
            'class_name' => 'leaf_whole',
            'bbox_xyxy' => [10 + $i, 10, 50, 40],
            'polygon' => [[10 + $i, 10], [50, 10], [50, 40], [10, 40]],
            'segmentation_score' => $score,
            'detector_score' => 0.8,
            'area_px' => 1200.0,
            'area_cm2' => 3.0,
            'leaf_name' => "{$filename}__leaf_{$i}",
        ]);
    }

    return $image;
}

it('turns guests away from every review route', function () {
    $job = reviewJob(User::factory()->create());
    $image = reviewSheet($job, 'a.jpg', [0.99]);

    $this->get("/digitisation/jobs/{$job->external_job_id}/segmentation")->assertRedirect('/login');
    $this->getJson("/api/segmentation-review/{$job->external_job_id}")->assertUnauthorized();
    $this->getJson("/api/segmentation-review/{$job->external_job_id}/images/{$image->image_id}")->assertUnauthorized();
    $this->getJson("/api/segmentation-review/{$job->external_job_id}/images/{$image->image_id}/image")->assertUnauthorized();
});

it('lets a senior botanist read and edit any job, a junior only their own, and an admin neither', function (string $viewer, bool $visible, bool $canEdit) {
    $owner = User::factory()->create();
    $job = reviewJob(str_starts_with($viewer, 'ownerless') ? null : $owner);
    $image = reviewSheet($job, 'a.jpg', [0.99]);

    $user = match ($viewer) {
        'owner' => $owner,
        'admin' => User::factory()->create(['role' => 'admin']),
        'senior', 'ownerless-senior' => User::factory()->create(['role' => 'senior_botanist']),
        'other', 'ownerless' => User::factory()->create(['role' => 'junior_botanist']),
    };
    $this->actingAs($user);

    if (! $visible) {
        $this->getJson("/api/segmentation-review/{$job->external_job_id}")->assertStatus($viewer === 'admin' ? 403 : 404);

        return;
    }

    $this->getJson("/api/segmentation-review/{$job->external_job_id}")
        ->assertOk()
        ->assertJsonPath('can_edit', $canEdit);
    $this->getJson("/api/segmentation-review/{$job->external_job_id}/images/{$image->image_id}")->assertOk();

    $this->withoutVite()->get("/digitisation/jobs/{$job->external_job_id}/segmentation")
        ->assertOk()
        ->assertInertia(fn ($inertia) => $inertia
            ->component('user/segmentation-review')
            ->where('jobId', $job->external_job_id)
            ->where('canEdit', $canEdit));
})->with([
    'owner' => ['owner', true, true],
    'admin' => ['admin', false, false],
    'another senior botanist' => ['senior', true, true],
    'another junior botanist' => ['other', false, false],
    'ownerless job, junior' => ['ownerless', false, false],
    'ownerless job, senior' => ['ownerless-senior', true, true],
]);

it('404s a job that does not exist, for a botanist', function () {
    $this->actingAs(User::factory()->create(['role' => 'senior_botanist']))
        ->getJson('/api/segmentation-review/no-such-job')
        ->assertNotFound();
});

it('lists the sheets that need a look first, with the reason', function () {
    $owner = User::factory()->create();
    $job = reviewJob($owner);
    reviewSheet($job, 'clean.jpg', [0.99, 0.97]);
    reviewSheet($job, 'lowscore.jpg', [0.99, 0.80]);
    reviewSheet($job, 'dropped.jpg', [0.99], ['dropped_detections' => [['class_id' => 1, 'reason' => 'filtered_size']]]);
    reviewSheet($job, 'empty.jpg', []);
    reviewSheet($job, 'both.jpg', [0.70], ['dropped_detections' => [['class_id' => 1, 'reason' => 'no_mask']]]);
    ExtractJobImage::create(['job_id' => $job->job_id, 'original_filename' => 'not-ingested.jpg', 'stored_path' => 'x/y.jpg']);

    $payload = $this->actingAs($owner)->getJson("/api/segmentation-review/{$job->external_job_id}")
        ->assertOk()
        ->assertJsonPath('low_score_threshold', 0.93)
        ->assertJsonPath('sheets_without_review_data', 1)
        ->json();

    $order = array_column($payload['sheets'], 'filename');
    expect($order[0])->toBe('both.jpg')                       // two reasons first
        ->and(array_slice($order, -1))->toBe(['clean.jpg'])    // nothing to look at last
        ->and($order)->not->toContain('not-ingested.jpg');

    $byName = array_column($payload['sheets'], null, 'filename');
    expect($byName['both.jpg']['attention'])->toBe(['dropped', 'low_score'])
        ->and($byName['empty.jpg']['attention'])->toBe(['no_components'])
        ->and($byName['lowscore.jpg']['attention'])->toBe(['low_score'])
        ->and($byName['lowscore.jpg']['min_segmentation_score'])->toBe(0.8)
        ->and($byName['clean.jpg']['attention'])->toBe([])
        ->and($byName['clean.jpg']['component_count'])->toBe(2)
        ->and($byName['clean.jpg']['px_per_cm'])->toEqual(20.0)
        ->and($byName['clean.jpg']['review_status'])->toBe('pending');
});

it('returns every component with its polygon, the dropped detections and the sheet frame', function () {
    $owner = User::factory()->create();
    $job = reviewJob($owner);
    $image = reviewSheet($job, 'a.jpg', [0.9], [
        'dropped_detections' => [['class_id' => 1, 'class_name' => 'leaf_partial', 'bbox_xyxy' => [1, 2, 3, 4], 'reason' => 'filtered_size']],
        'manual_rotation' => 90,
    ]);

    $json = $this->actingAs($owner)
        ->getJson("/api/segmentation-review/{$job->external_job_id}/images/{$image->image_id}")
        ->assertOk()->json();

    expect($json['analysis_width'])->toBe(1000)
        ->and($json['analysis_height'])->toBe(800)
        ->and($json['rotation'])->toBe(90)
        ->and($json['image_url'])->toContain("/api/segmentation-review/{$job->external_job_id}/images/{$image->image_id}/image")
        ->and($json['dropped'][0]['reason'])->toBe('filtered_size')
        ->and($json['components'])->toHaveCount(1);

    $component = $json['components'][0];
    expect($component['polygon'])->toBe([[10, 10], [50, 10], [50, 40], [10, 40]])
        ->and($component['segmentation_score'])->toBe(0.9)    // a number, not a pgsql string
        ->and($component['area_cm2'])->toEqual(3.0)
        ->and($component['status'])->toBe('pending');
});

it('404s a sheet that has no review data', function () {
    $owner = User::factory()->create();
    $job = reviewJob($owner);
    $image = ExtractJobImage::create(['job_id' => $job->job_id, 'original_filename' => 'n.jpg', 'stored_path' => 'x/n.jpg']);

    $this->actingAs($owner)
        ->getJson("/api/segmentation-review/{$job->external_job_id}/images/{$image->image_id}")
        ->assertNotFound();
});

it('streams the original image to a signed-in user', function () {
    $uploads = sys_get_temp_dir().'/seg-review-'.uniqid();
    File::ensureDirectoryExists("{$uploads}/review/job-review-001");
    File::put("{$uploads}/review/job-review-001/a.jpg", 'JPEG-BYTES');
    config()->set('services.image_quality_check.uploads_dir', $uploads);

    $owner = User::factory()->create();
    $job = reviewJob($owner);
    $image = reviewSheet($job, 'a.jpg', [0.9]);
    $missing = reviewSheet($job, 'missing.jpg', [0.9]);
    $url = "/api/segmentation-review/{$job->external_job_id}/images/{$image->image_id}/image";

    $response = $this->actingAs($owner)->get($url);
    $response->assertOk();
    expect(file_get_contents($response->baseResponse->getFile()->getPathname()))->toBe('JPEG-BYTES');

    $this->actingAs($owner)->getJson("/api/segmentation-review/{$job->external_job_id}/images/{$missing->image_id}/image")->assertNotFound();
    // Reading is open to any signed-in user.
    $this->actingAs(User::factory()->create(['role' => 'senior_botanist']))->get($url)->assertOk();

    File::deleteDirectory($uploads);
});

it('derives each measurement row\'s review status from its component and exposes the review link', function () {
    $owner = User::factory()->create();
    $job = reviewJob($owner);
    $image = reviewSheet($job, 'a.jpg', [0.99, 0.99]);
    $image->components()->where('leaf_name', 'a.jpg__leaf_1')->update(['status' => 'confirmed']);
    reviewSheet($job, 'b.jpg', []);

    foreach (['a.jpg__leaf_0', 'a.jpg__leaf_1', 'no-such-component'] as $name) {
        PlantMeasurement::create(['job_id' => $job->job_id, 'component_name' => $name, 'area' => 3.0]);
    }

    $json = $this->actingAs($owner)->getJson("/api/digitisation/jobs/{$job->external_job_id}/outputs")->assertOk()->json();
    $status = array_column($json['measurements'], 'review_status', 'component_name');

    expect($status)->toBe(['a.jpg__leaf_0' => 'pending', 'a.jpg__leaf_1' => 'confirmed', 'no-such-component' => null])
        ->and($json['segmentation_review']['sheets_total'])->toBe(2)
        ->and($json['segmentation_review']['sheets_unreviewed'])->toBe(2)
        ->and($json['segmentation_review']['url'])->toEndWith("/digitisation/jobs/{$job->external_job_id}/segmentation");

    // Any non-junior signed-in user may open the page (read-only), so any signed-in user is given the link.
    $this->actingAs(User::factory()->create(['role' => 'senior_botanist']))->getJson("/api/digitisation/jobs/{$job->external_job_id}/outputs")
        ->assertOk()
        ->assertJsonPath('segmentation_review.url', fn ($url) => str_ends_with($url, "/digitisation/jobs/{$job->external_job_id}/segmentation"));
});

it('counts sheets whose segmentation is unreviewed on the jobs list', function () {
    $owner = User::factory()->create();
    $job = reviewJob($owner);
    reviewSheet($job, 'a.jpg', [0.99]);
    reviewSheet($job, 'b.jpg', [0.99], ['review_status' => 'confirmed']);

    $item = collect($this->actingAs($owner)->getJson('/api/digitisation/jobs')->assertOk()->json('data'))
        ->firstWhere('job_id', $job->external_job_id);

    expect($item['segmentation_unreviewed_count'])->toBe(1)
        ->and($item['segmentation_review_url'])->toEndWith("/digitisation/jobs/{$job->external_job_id}/segmentation");
});

it('lets the Editing page pick a species, then a sheet, and link its segmentation review', function () {
    $junior = User::factory()->create(['role' => 'junior_botanist']);
    $senior = User::factory()->create(['role' => 'senior_botanist']);

    $alatus = PlantSpecies::create(['scientific_name' => 'Dipterocarpus alatus']);
    $empty = PlantSpecies::create(['scientific_name' => 'Shorea nosheets']);

    $mine = reviewSheet(reviewJob($junior, 'job-mine'), 'a.jpg', [0.99]);
    $theirs = reviewSheet(reviewJob($senior, 'job-theirs'), 'b.jpg', [0.99]);
    $notIngested = reviewSheet(reviewJob($junior, 'job-empty'), 'c.jpg', [], ['components_imported_at' => null]);
    $sheet = fn ($image) => HerbariumSheets::create([
        'plant_id' => $alatus->plant_id, 'scientific_name' => $alatus->scientific_name, 'source_image_id' => $image->image_id,
    ]);
    $own = $sheet($mine);
    $other = $sheet($theirs);
    $none = $sheet($notIngested);

    // Only species that have sheets, matched case-insensitively.
    $this->actingAs($junior)->getJson('/api/editing/species?q=ALATUS')
        ->assertOk()->assertJsonCount(1)->assertJsonPath('0.sheets_count', 3);
    $this->actingAs($junior)->getJson('/api/editing/species?q=nosheets')->assertOk()->assertJsonCount(0);
    expect($empty->plant_id)->not->toBe($alatus->plant_id);

    $urls = fn (User $user) => collect($this->actingAs($user)->getJson("/api/editing/species/{$alatus->plant_id}/sheets")->assertOk()->json())
        ->pluck('segmentation_url', 'sheet_id');

    // A junior can open only their own job's review, and only when it has segmentation data.
    $junior_urls = $urls($junior);
    expect($junior_urls[$own->sheet_id])->toEndWith("/digitisation/jobs/job-mine/segmentation?image={$mine->image_id}")
        ->and($junior_urls[$other->sheet_id])->toBeNull()
        ->and($junior_urls[$none->sheet_id])->toBeNull();
    expect($urls($senior)[$other->sheet_id])->not->toBeNull();
});

it('opens the segmentation review on the requested sheet, ignoring ids from other jobs', function () {
    $user = User::factory()->create(['role' => 'senior_botanist']);
    $job = reviewJob($user);
    $first = reviewSheet($job, 'a.jpg', [0.5]);
    $second = reviewSheet($job, 'b.jpg', [0.99]);
    $foreign = reviewSheet(reviewJob($user, 'job-other'), 'z.jpg', [0.99]);

    $focus = fn (?int $id) => $this->withoutVite()->actingAs($user)
        ->get("/digitisation/jobs/{$job->external_job_id}/segmentation".($id ? "?image={$id}" : ''));

    $focus($second->image_id)->assertInertia(fn ($page) => $page
        ->where('focusImageId', $second->image_id)->where('initialSheet.image_id', $second->image_id));
    $focus($foreign->image_id)->assertInertia(fn ($page) => $page
        ->where('focusImageId', null)->where('initialSheet.image_id', $first->image_id));
    $focus(null)->assertInertia(fn ($page) => $page->where('focusImageId', null));
});
