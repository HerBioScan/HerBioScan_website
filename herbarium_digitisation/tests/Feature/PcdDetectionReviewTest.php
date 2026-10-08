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
