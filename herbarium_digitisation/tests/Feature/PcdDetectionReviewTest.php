<?php

use App\Models\ExtractJob;
use App\Models\ExtractJobImage;
use App\Models\PcdAnnotation;
use App\Models\PcdImage;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;

function makeJobWithImage(): array
{
    $user = User::factory()->create();

    $job = ExtractJob::create([
        'external_job_id' => 'job-detect-001',
        'job_name' => 'Detection Review Run',
        'status' => 'running',
        'user_id' => $user->user_id,
    ]);

    $jobImage = ExtractJobImage::create([
        'job_id' => $job->job_id,
        'original_filename' => 'sheet.jpg',
        'stored_path' => 'uploads/job-detect-001/sheet.jpg',
        // corrected_path already lives on s3 (post colour-correction) — the
        // controller prefers it over the local original, which keeps this
        // test disk-fake-friendly (File:: reads the real filesystem, Storage
        // fakes don't intercept it).
        'corrected_path' => 'digitisation/corrected/sheet.jpg',
        'accepted_for_submission' => true,
    ]);

    return [$user, $job, $jobImage];
}

it('imports an unverified PCD candidate from a detections callback, idempotently', function () {
    Storage::fake('s3');
    config()->set('services.herbascan.callback_token', 'herbascan-test-secret');

    [$user, $job, $jobImage] = makeJobWithImage();

    Storage::disk('s3')->put(
        'digitisation/corrected/sheet.jpg',
        UploadedFile::fake()->image('sheet.jpg', 400, 300)->getContent(),
    );

    $payload = [
        'detections' => [
            ['class_id' => 2, 'class_name' => 'leaf', 'x1' => 100, 'y1' => 50, 'x2' => 300, 'y2' => 250, 'confidence' => 0.91],
        ],
    ];
    $headers = ['Authorization' => 'Bearer herbascan-test-secret'];

    $first = $this->postJson(
        "/api/internal/herbascan/jobs/{$job->external_job_id}/images/{$jobImage->image_id}/detections",
        $payload,
        $headers
    );
    $first->assertOk()->assertJsonPath('message', 'OK');

    expect(PcdImage::where('source_extract_job_image_id', $jobImage->image_id)->count())->toBe(1);

    $pcdImage = PcdImage::where('source_extract_job_image_id', $jobImage->image_id)->firstOrFail();
    expect($pcdImage->source)->toBe('digitisation');
    expect($pcdImage->verified_at)->toBeNull();
    expect(PcdAnnotation::where('pcd_image_id', $pcdImage->image_id)->count())->toBe(1);

    $jobImage->refresh();
    expect($jobImage->detections_payload)->not->toBeNull();

    // Replay: idempotent, no duplicate PcdImage.
    $second = $this->postJson(
        "/api/internal/herbascan/jobs/{$job->external_job_id}/images/{$jobImage->image_id}/detections",
        $payload,
        $headers
    );
    $second->assertOk();
    expect(PcdImage::where('source_extract_job_image_id', $jobImage->image_id)->count())->toBe(1);
});

it('resumes digitisation on verify when Herbascan accepts the boxes', function () {
    Storage::fake('s3');
    config()->set('services.herbascan.url', 'http://herbascan.test');
    config()->set('services.herbascan.api_key', 'herbascan-api-key');

    [$user, $job, $jobImage] = makeJobWithImage();
    $jobImage->update(['detections_payload' => [['class_id' => 0, 'x1' => 0, 'y1' => 0, 'x2' => 10, 'y2' => 10]]]);

    $pcdImage = PcdImage::create([
        'original_filename' => 'sheet.jpg',
        'storage_path' => 'pcd-images/originals/sheet.jpg',
        'width' => 1000,
        'height' => 500,
        'source' => 'digitisation',
        'source_extract_job_image_id' => $jobImage->image_id,
        'uploaded_by' => $user->user_id,
    ]);
    $pcdImage->annotations()->create([
        'class_id' => 0,
        'x_center' => 0.5,
        'y_center' => 0.5,
        'width' => 0.2,
        'height' => 0.2,
        'annotator_id' => $user->user_id,
    ]);

    Http::fake([
        'http://herbascan.test/api/v1/digitisation/*' => Http::response(['message' => 'resumed'], 200),
    ]);

    $response = $this->actingAs($user)->putJson("/api/pcd-images/{$pcdImage->image_id}/verify");
    $response->assertOk()->assertJsonPath('resumed', true);

    $pcdImage->refresh();
    $jobImage->refresh();
    expect($pcdImage->verified_at)->not->toBeNull();
    expect($jobImage->pcd_resumed_at)->not->toBeNull();

    Http::assertSent(function ($request) use ($job, $jobImage) {
        return $request->url() === "http://herbascan.test/api/v1/digitisation/{$job->external_job_id}/images/{$jobImage->image_id}/resume"
            && $request->data()['boxes'][0]['class_id'] === 0;
    });
});

it('reports detection-review progress on the digitisation results payload', function () {
    Storage::fake('s3');
    [$user, $job, $jobImage] = makeJobWithImage();
    $jobImage->update(['accepted_for_submission' => true, 'detections_payload' => []]);

    $url = "/api/digitisation/jobs/{$job->external_job_id}/ocr-results";

    $this->actingAs($user)->getJson($url)->assertOk()
        ->assertJsonPath('awaiting_detection_review_count', 1)
        ->assertJsonPath('detection_review_total_count', 1);

    $jobImage->update(['pcd_resumed_at' => now()]);

    $this->actingAs($user)->getJson($url)->assertOk()
        ->assertJsonPath('awaiting_detection_review_count', 0)
        ->assertJsonPath('detection_review_total_count', 1);
});

it('filters the jobs list by category and reports per-category totals beyond the page size', function () {
    $user = User::factory()->create();
    $make = fn (array $attrs) => ExtractJob::create(array_merge(['user_id' => $user->user_id, 'iqc_status' => 'completed', 'progress_step' => 'x_submitted'], $attrs));

    foreach (range(1, 3) as $i) {
        $make(['status' => 'completed', 'ocr_status' => 'completed']);
    }
    // Older than the completed jobs: used to fall off page 1.
    $failed = $make(['status' => 'running', 'ocr_status' => 'failed', 'ocr_progress_step' => 'ocr_submission_failed', 'created_at' => now()->subDays(5)]);
    $make(['status' => 'running', 'ocr_status' => 'running', 'created_at' => now()->subDays(6)]);

    $all = $this->actingAs($user)->getJson('/api/digitisation/jobs?per_page=2')->assertOk();
    $all->assertJsonPath('counts', ['pending_review' => 0, 'successful' => 3, 'processing' => 1, 'failed' => 1, 'all' => 5]);

    $this->actingAs($user)->getJson('/api/digitisation/jobs?per_page=2&filter=failed')->assertOk()
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('data.0.job_id', $failed->external_job_id)
        ->assertJsonPath('counts.successful', 3);

    $this->actingAs($user)->getJson('/api/digitisation/jobs?per_page=2&filter=successful')->assertOk()
        ->assertJsonCount(2, 'data')
        ->assertJsonPath('meta.total', 3);

    // Numbered pages: page 2 holds the remaining job.
    $this->actingAs($user)->getJson('/api/digitisation/jobs?per_page=2&page=2&filter=successful')->assertOk()
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('meta.current_page', 2);
});

it('lists the source job on digitisation PCD images and null on manual uploads', function () {
    [$user, $job, $jobImage] = makeJobWithImage();

    $digitisation = PcdImage::create([
        'original_filename' => 'sheet.jpg',
        'storage_path' => 'pcd-images/originals/sheet.jpg',
        'width' => 1000,
        'height' => 500,
        'source' => 'digitisation',
        'source_extract_job_image_id' => $jobImage->image_id,
        'uploaded_by' => $user->user_id,
    ]);
    $manual = PcdImage::create([
        'original_filename' => 'manual.jpg',
        'storage_path' => 'pcd-images/originals/manual.jpg',
        'width' => 1000,
        'height' => 500,
        'uploaded_by' => $user->user_id,
    ]);

    $images = collect($this->actingAs($user)->getJson('/api/pcd-images')->assertOk()->json('images'))
        ->keyBy('id');

    expect($images[$digitisation->image_id]['jobId'])->toBe('job-detect-001');
    expect($images[$digitisation->image_id]['jobName'])->toBe('Detection Review Run');
    expect($images[$manual->image_id]['jobId'])->toBeNull();
    expect($images[$manual->image_id]['jobName'])->toBeNull();
});

it('still verifies locally when the Herbascan resume call fails', function () {
    Storage::fake('s3');
    config()->set('services.herbascan.url', 'http://herbascan.test');
    config()->set('services.herbascan.api_key', 'herbascan-api-key');

    [$user, $job, $jobImage] = makeJobWithImage();
    $jobImage->update(['detections_payload' => [['class_id' => 0, 'x1' => 0, 'y1' => 0, 'x2' => 10, 'y2' => 10]]]);

    $pcdImage = PcdImage::create([
        'original_filename' => 'sheet.jpg',
        'storage_path' => 'pcd-images/originals/sheet.jpg',
        'width' => 1000,
        'height' => 500,
        'source' => 'digitisation',
        'source_extract_job_image_id' => $jobImage->image_id,
        'uploaded_by' => $user->user_id,
    ]);
    $pcdImage->annotations()->create([
        'class_id' => 0,
        'x_center' => 0.5,
        'y_center' => 0.5,
        'width' => 0.2,
        'height' => 0.2,
        'annotator_id' => $user->user_id,
    ]);

    Http::fake([
        'http://herbascan.test/api/v1/digitisation/*' => Http::response('not implemented', 404),
    ]);

    $response = $this->actingAs($user)->putJson("/api/pcd-images/{$pcdImage->image_id}/verify");
    $response->assertOk()->assertJsonPath('resumed', false);

    $pcdImage->refresh();
    $jobImage->refresh();
    expect($pcdImage->verified_at)->not->toBeNull();
    expect($jobImage->pcd_resumed_at)->toBeNull();
});

it('resumes all awaiting images with raw boxes via resume-remaining', function () {
    config()->set('services.herbascan.url', 'http://herbascan.test');
    config()->set('services.herbascan.api_key', 'herbascan-api-key');

    [$user, $job, $jobImage] = makeJobWithImage();
    $jobImage->update(['detections_payload' => [['class_id' => 0, 'x1' => 0, 'y1' => 0, 'x2' => 10, 'y2' => 10]]]);

    Http::fake(['http://herbascan.test/api/v1/digitisation/*' => Http::response(['resumed' => 1], 202)]);

    $this->postJson("/api/digitisation/jobs/{$job->external_job_id}/detection-review/resume-remaining")
        ->assertOk()
        ->assertJsonPath('resumed', 1);

    expect($jobImage->fresh()->pcd_resumed_at)->not->toBeNull();
    Http::assertSent(fn($request) => $request->url() === "http://herbascan.test/api/v1/digitisation/{$job->external_job_id}/resume-remaining");
});

it('rejects resume-remaining when nothing awaits review', function () {
    [$user, $job, $jobImage] = makeJobWithImage();

    $this->postJson("/api/digitisation/jobs/{$job->external_job_id}/detection-review/resume-remaining")
        ->assertStatus(422);
});

it('leaves images awaiting when HerbaScan rejects resume-remaining', function () {
    config()->set('services.herbascan.url', 'http://herbascan.test');

    [$user, $job, $jobImage] = makeJobWithImage();
    $jobImage->update(['detections_payload' => [['class_id' => 0, 'x1' => 0, 'y1' => 0, 'x2' => 10, 'y2' => 10]]]);

    Http::fake(['http://herbascan.test/api/v1/digitisation/*' => Http::response('nope', 404)]);

    $this->postJson("/api/digitisation/jobs/{$job->external_job_id}/detection-review/resume-remaining")
        ->assertStatus(502);

    expect($jobImage->fresh()->pcd_resumed_at)->toBeNull();
});

it('does not flag a job as stuck while detections await review', function () {
    [$user, $job, $jobImage] = makeJobWithImage();
    $jobImage->update(['detections_payload' => [['class_id' => 0, 'x1' => 0, 'y1' => 0, 'x2' => 10, 'y2' => 10]]]);
    ExtractJob::where('job_id', $job->job_id)->update(['status' => 'running', 'updated_at' => now()->subDay()]);

    $stuck = (new ReflectionMethod(\App\Http\Controllers\DigitisationController::class, 'isHerbascanStuck'))
        ->invoke(app(\App\Http\Controllers\DigitisationController::class), $job->fresh());

    expect($stuck)->toBeFalse();

    $jobImage->update(['pcd_resumed_at' => now()]);
    $stuckAfterResume = (new ReflectionMethod(\App\Http\Controllers\DigitisationController::class, 'isHerbascanStuck'))
        ->invoke(app(\App\Http\Controllers\DigitisationController::class), $job->fresh());

    expect($stuckAfterResume)->toBeTrue();
});

it('imports detections for a guest job that has no owning user', function () {
    Storage::fake('s3');
    config()->set('services.herbascan.callback_token', 'herbascan-test-secret');

    [$user, $job, $jobImage] = makeJobWithImage();
    $job->update(['user_id' => null]);
    Storage::disk('s3')->put(
        'digitisation/corrected/sheet.jpg',
        UploadedFile::fake()->image('sheet.jpg', 400, 300)->getContent(),
    );

    $this->postJson(
        "/api/internal/herbascan/jobs/{$job->external_job_id}/images/{$jobImage->image_id}/detections",
        ['detections' => [['class_id' => 2, 'x1' => 10, 'y1' => 10, 'x2' => 100, 'y2' => 100]]],
        ['Authorization' => 'Bearer herbascan-test-secret'],
    )->assertOk();

    $pcdImage = PcdImage::where('source_extract_job_image_id', $jobImage->image_id)->first();
    expect($pcdImage)->not->toBeNull();
    expect($pcdImage->uploaded_by)->toBeNull();
    expect($pcdImage->annotations()->count())->toBe(1);
    expect($pcdImage->annotations()->first()->annotator_id)->toBeNull();
});

it('does not start a retrain run until every split has a verified image', function () {
    Storage::fake('s3');
    \Illuminate\Support\Facades\Queue::fake();
    $user = User::factory()->create();
    \App\Models\PipelineSetting::updatePcdRetrainThreshold(2);

    foreach (['train', 'train'] as $split) {
        PcdImage::create([
            'original_filename' => 'a.jpg', 'storage_path' => 'x.jpg', 'width' => 10, 'height' => 10,
            'split' => $split, 'uploaded_by' => $user->user_id, 'verified_at' => now(),
        ]);
    }

    $this->artisan('pcd:check-retrain-threshold')
        ->expectsOutputToContain('no verified images yet in split(s): val, test')
        ->assertExitCode(0);
    expect(\App\Models\PcdRetrainRun::count())->toBe(0);

    foreach (['val', 'test'] as $split) {
        PcdImage::create([
            'original_filename' => 'b.jpg', 'storage_path' => 'y.jpg', 'width' => 10, 'height' => 10,
            'split' => $split, 'uploaded_by' => $user->user_id, 'verified_at' => now(),
        ]);
    }

    $this->artisan('pcd:check-retrain-threshold')->assertExitCode(0);
    expect(\App\Models\PcdRetrainRun::count())->toBe(1);
    expect(\App\Models\PcdRetrainRun::first()->triggered_by)->toBeNull();
    \Illuminate\Support\Facades\Queue::assertPushed(\App\Jobs\DispatchPcdRetrainJob::class);
});

it('refuses to start a retrain run while a split has no verified images', function () {
    Storage::fake('s3');
    \Illuminate\Support\Facades\Queue::fake();
    $user = User::factory()->create();

    expect(fn () => app(\App\Services\PcdRetrainService::class)->startRun($user->user_id))
        ->toThrow(RuntimeException::class, 'missing: train, val, test');
    expect(\App\Models\PcdRetrainRun::count())->toBe(0);
});

function makeBaseDatasetZip(array $entries): UploadedFile
{
    $path = tempnam(sys_get_temp_dir(), 'base-ds-').'.zip';
    $zip = new ZipArchive;
    $zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE);
    foreach ($entries as $name => $contents) {
        $zip->addFromString($name, $contents);
    }
    $zip->close();

    return new UploadedFile($path, 'base.zip', 'application/zip', null, true);
}

function fullBaseDatasetEntries(): array
{
    // No test/ folder: the base dataset only has train and val.
    $entries = [];
    foreach (['train', 'val'] as $split) {
        $entries["images/{$split}/a.jpg"] = 'img-'.$split;
        $entries["labels/{$split}/a.txt"] = '0 0.5 0.5 0.2 0.2';
    }

    return $entries;
}

it('lets an admin upload a base dataset and merges it into the retrain zip', function () {
    Storage::fake('s3');
    $admin = User::factory()->create(['role' => 'admin']);

    $this->actingAs($admin)
        ->post('/admin/pcd-retrain/base-dataset', ['dataset' => makeBaseDatasetZip(fullBaseDatasetEntries())])
        ->assertSessionHasNoErrors();

    $base = app(\App\Services\PcdBaseDatasetService::class);
    expect($base->counts())->toBe(['train' => 1, 'val' => 1, 'test' => 0]);

    // No verified images at all: the base set alone is enough to export,
    // and its files are prefixed so they can't collide with {image_id}.ext.
    ['path' => $path] = app(\App\Services\PcdDatasetExportService::class)->buildZip();
    $zip = new ZipArchive;
    $zip->open($path);
    expect($zip->locateName('images/train/base_a.jpg'))->not->toBeFalse();
    expect($zip->locateName('labels/val/base_a.txt'))->not->toBeFalse();
    $zip->close();
    @unlink($path);

    // The manual download stays verified-only.
    expect(fn () => app(\App\Services\PcdDatasetExportService::class)->buildZip(includeBase: false))
        ->toThrow(RuntimeException::class);
});

it('ignores any test folder in a base dataset zip', function () {
    Storage::fake('s3');
    $base = app(\App\Services\PcdBaseDatasetService::class);

    $base->store(makeBaseDatasetZip(fullBaseDatasetEntries() + [
        'images/test/z.jpg' => 'x',
        'labels/test/z.txt' => '0 0.5 0.5 0.2 0.2',
    ]));

    expect($base->counts()['test'])->toBe(0);
});

it('rejects a base dataset with unlabelled images or no YOLO layout', function () {
    Storage::fake('s3');
    $base = app(\App\Services\PcdBaseDatasetService::class);

    expect(fn () => $base->store(makeBaseDatasetZip(['readme.txt' => 'x'])))
        ->toThrow(RuntimeException::class, 'No images found');
    expect(fn () => $base->store(makeBaseDatasetZip(['images/train/a.jpg' => 'x'])))
        ->toThrow(RuntimeException::class, 'no matching label');
    expect($base->meta())->toBeNull();
});

it('counts base-dataset images towards train/val readiness, but test needs a verified image', function () {
    Storage::fake('s3');
    \Illuminate\Support\Facades\Queue::fake();
    $user = User::factory()->create();

    app(\App\Services\PcdBaseDatasetService::class)->store(makeBaseDatasetZip(fullBaseDatasetEntries()));

    expect(fn () => app(\App\Services\PcdRetrainService::class)->startRun($user->user_id))
        ->toThrow(RuntimeException::class, 'missing: test');

    PcdImage::create([
        'original_filename' => 't.jpg', 'storage_path' => 't.jpg', 'width' => 10, 'height' => 10,
        'split' => 'test', 'uploaded_by' => $user->user_id, 'verified_at' => now(),
    ]);

    $run = app(\App\Services\PcdRetrainService::class)->startRun($user->user_id);

    expect($run->status)->toBe('pending');
});

it('stores the requested epochs on the run', function () {
    Storage::fake('s3');
    \Illuminate\Support\Facades\Queue::fake();
    $user = User::factory()->create();

    foreach (['train', 'val', 'test'] as $split) {
        PcdImage::create([
            'original_filename' => 'a.jpg', 'storage_path' => 'x.jpg', 'width' => 10, 'height' => 10,
            'split' => $split, 'uploaded_by' => $user->user_id, 'verified_at' => now(),
        ]);
    }

    $run = app(\App\Services\PcdRetrainService::class)->startRun($user->user_id, 7);

    expect($run->fresh()->epochs)->toBe(7);
    \Illuminate\Support\Facades\Queue::assertPushed(\App\Jobs\DispatchPcdRetrainJob::class);
});

function makeRetrainRun(string $status, array $attrs = []): \App\Models\PcdRetrainRun
{
    return \App\Models\PcdRetrainRun::create(array_merge([
        'external_run_id' => (string) \Illuminate\Support\Str::uuid(),
        'status' => $status,
        'epochs' => 5,
    ], $attrs));
}

it('flags a long-pending run as a queue worker problem and a silent in-flight run as stale', function () {
    $pending = makeRetrainRun('pending');
    expect($pending->stuckReason())->toBeNull();
    $pending->forceFill(['created_at' => now()->subMinutes(3)])->save();
    expect($pending->fresh()->stuckReason())->toBe('worker');

    $running = makeRetrainRun('running');
    expect($running->stuckReason())->toBeNull();
    \Illuminate\Support\Facades\DB::table('pcd_retrain_runs')->where('id', $running->id)->update(['updated_at' => now()->subMinutes(20)]);
    expect($running->fresh()->stuckReason())->toBe('stale');
});

it('records step and epoch progress from the callback and broadcasts the same-status update', function () {
    config()->set('services.herbascan.callback_token', 'herbascan-test-secret');
    \Illuminate\Support\Facades\Event::fake([\App\Events\PcdRetrainRunStatusUpdated::class]);
    $user = User::factory()->create();
    $run = makeRetrainRun('running', ['triggered_by' => $user->user_id]);

    $this->postJson(
        "/api/internal/herbascan/pcd-retrain/{$run->external_run_id}/status",
        ['status' => 'running', 'step' => 'training', 'epoch' => 3, 'total_epochs' => 5, 'metrics' => ['map50' => 0.4]],
        ['Authorization' => 'Bearer herbascan-test-secret'],
    )->assertOk();

    $run->refresh();
    expect($run->step)->toBe('training');
    expect($run->progress)->toMatchArray(['epoch' => 3, 'total_epochs' => 5]);
    \Illuminate\Support\Facades\Event::assertDispatched(\App\Events\PcdRetrainRunStatusUpdated::class);
});

it('cancels a pending run and its queued job then does nothing', function () {
    \Illuminate\Support\Facades\Http::fake();
    $admin = User::factory()->create(['role' => 'admin']);
    $run = makeRetrainRun('pending');

    $this->actingAs($admin)->post("/admin/pcd-retrain/{$run->id}/cancel")->assertRedirect();

    expect($run->fresh()->status)->toBe('failed');
    expect($run->fresh()->error_message)->toBe('Cancelled by admin');
    \Illuminate\Support\Facades\Http::assertNothingSent();

    // The job that was already queued must not export/upload for a cancelled run.
    (new \App\Jobs\DispatchPcdRetrainJob($run->id))->handle(
        app(\App\Services\PcdDatasetExportService::class),
        app(\App\Services\PcdRetrainService::class),
        app(\App\Services\PcdRetrainRunStateService::class),
    );
    \Illuminate\Support\Facades\Http::assertNothingSent();
});

it('cancels a running run via Herbascan and closes it locally even if Herbascan no longer knows it', function () {
    $admin = User::factory()->create(['role' => 'admin']);
    $run = makeRetrainRun('running');
    \Illuminate\Support\Facades\Http::fake(['*' => \Illuminate\Support\Facades\Http::response(['detail' => 'nope'], 404)]);

    $this->actingAs($admin)->post("/admin/pcd-retrain/{$run->id}/cancel")->assertRedirect();

    \Illuminate\Support\Facades\Http::assertSent(fn ($r) => str_ends_with($r->url(), "/pcd/retrain/{$run->external_run_id}/cancel"));
    expect($run->fresh()->status)->toBe('failed');
});

it('only retries a failed run, reusing its epochs', function () {
    Storage::fake('s3');
    \Illuminate\Support\Facades\Queue::fake();
    $admin = User::factory()->create(['role' => 'admin']);
    foreach (['train', 'val', 'test'] as $split) {
        PcdImage::create([
            'original_filename' => 'a.jpg', 'storage_path' => 'x.jpg', 'width' => 10, 'height' => 10,
            'split' => $split, 'uploaded_by' => $admin->user_id, 'verified_at' => now(),
        ]);
    }

    $completed = makeRetrainRun('promoted', ['epochs' => 9]);
    $this->actingAs($admin)->post("/admin/pcd-retrain/{$completed->id}/retry")->assertSessionHasErrors('run');
    expect(\App\Models\PcdRetrainRun::count())->toBe(1);

    $failed = makeRetrainRun('failed', ['epochs' => 9]);
    $this->actingAs($admin)->post("/admin/pcd-retrain/{$failed->id}/retry")->assertSessionDoesntHaveErrors();

    expect(\App\Models\PcdRetrainRun::latest('id')->first()->epochs)->toBe(9);
    \Illuminate\Support\Facades\Queue::assertPushed(\App\Jobs\DispatchPcdRetrainJob::class);
});

it('lists the images snapshot of a run grouped by split', function () {
    $admin = User::factory()->create(['role' => 'admin']);
    $image = PcdImage::create([
        'original_filename' => 'leaf.jpg', 'storage_path' => 'x.jpg', 'width' => 10, 'height' => 10,
        'split' => 'val', 'uploaded_by' => $admin->user_id, 'verified_at' => now(),
    ]);
    $run = makeRetrainRun('completed', ['dataset_image_ids' => ['train' => [], 'val' => [$image->image_id], 'test' => []]]);

    $this->actingAs($admin)->getJson("/admin/pcd-retrain/{$run->id}/images")
        ->assertOk()
        ->assertJsonPath('images.0.filename', 'leaf.jpg')
        ->assertJsonPath('images.0.split', 'val');
});
