<?php

use App\Models\ExtractJob;
use App\Models\ExtractJobImage;
use App\Models\User;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Http;

/** A 2x1 PNG: red on the left, blue on the right, so any turn of it is easy to read back. */
function rotationPng(): string
{
    $im = imagecreatetruecolor(2, 1);
    imagesetpixel($im, 0, 0, imagecolorallocate($im, 255, 0, 0));
    imagesetpixel($im, 1, 0, imagecolorallocate($im, 0, 0, 255));
    ob_start();
    imagepng($im);

    return (string) ob_get_clean();
}

/**
 * A job ready to submit, with one accepted sheet whose file is $bytes under a temp uploads dir.
 *
 * @return array{0: User, 1: ExtractJob, 2: ExtractJobImage, 3: string}
 */
function submittableSheet(string $bytes, array $attrs = [], string $filename = 'sheet.png'): array
{
    $uploads = sys_get_temp_dir().'/rotation-'.uniqid();
    File::ensureDirectoryExists("{$uploads}/run");
    File::put("{$uploads}/run/{$filename}", $bytes);
    config()->set('services.image_quality_check.uploads_dir', $uploads);
    config()->set('services.ocr_pipeline.url', 'http://ocr-service');
    config()->set('services.herbascan.url', 'http://herbascan-service');

    Http::fake([
        'http://ocr-service/*' => Http::response(['status' => 'accepted'], 202),
        'http://herbascan-service/*' => Http::response(['status' => 'accepted'], 202),
    ]);

    $owner = User::factory()->create();
    $job = ExtractJob::create([
        'external_job_id' => 'job-rotation-001',
        'job_name' => 'Rotation Run',
        'status' => 'pending',
        'iqc_status' => 'completed',
        'progress_step' => 'quality_check_pass',
        'user_id' => $owner->user_id,
    ]);
    $image = ExtractJobImage::create(array_merge([
        'job_id' => $job->job_id,
        'original_filename' => $filename,
        'stored_path' => "run/{$filename}",
        'accepted_for_submission' => true,
    ], $attrs));

    return [$owner, $job, $image, $uploads];
}

it('bakes the manual rotation into an upright copy and sends that to OCR and HerbaScan', function () {
    [$owner, $job, $image, $uploads] = submittableSheet(rotationPng(), ['manual_rotation' => 90]);

    $this->actingAs($owner)->postJson("/api/digitisation/jobs/{$job->external_job_id}/submit")
        ->assertOk()
        ->assertJsonPath('warnings', []);

    $image->refresh();
    expect($image->upright_path)->toBe('run/upright_sheet.png');

    // 90 is clockwise: the left (red) pixel ends up on top of a 1x2 image.
    [$width, $height] = getimagesize("{$uploads}/run/upright_sheet.png");
    $upright = imagecreatefrompng("{$uploads}/run/upright_sheet.png");
    expect([$width, $height])->toBe([1, 2])
        ->and(imagecolorat($upright, 0, 0) & 0xFFFFFF)->toBe(0xFF0000)
        ->and(imagecolorat($upright, 0, 1) & 0xFFFFFF)->toBe(0x0000FF);

    // The original is untouched, and both services got the upright bytes.
    $uprightBytes = File::get("{$uploads}/run/upright_sheet.png");
    expect(File::get("{$uploads}/run/sheet.png"))->toBe(rotationPng());
    Http::assertSent(fn ($request) => str_starts_with($request->url(), 'http://ocr-service') && str_contains($request->body(), $uprightBytes));
    Http::assertSent(fn ($request) => str_starts_with($request->url(), 'http://herbascan-service') && str_contains($request->body(), $uprightBytes));
    // The OCR callback still matches on the original path.
    Http::assertSent(fn ($request) => str_starts_with($request->url(), 'http://ocr-service') && str_contains($request->body(), 'run\\/sheet.png'));

    File::deleteDirectory($uploads);
});

it('sends the original and makes no copy when the sheet needs no rotation', function () {
    [$owner, $job, $image, $uploads] = submittableSheet(rotationPng());

    $this->actingAs($owner)->postJson("/api/digitisation/jobs/{$job->external_job_id}/submit")->assertOk();

    expect($image->refresh()->upright_path)->toBeNull()
        ->and(File::exists("{$uploads}/run/upright_sheet.png"))->toBeFalse();
    Http::assertSent(fn ($request) => str_starts_with($request->url(), 'http://herbascan-service') && str_contains($request->body(), rotationPng()));

    File::deleteDirectory($uploads);
});

it('warns and sends the original when the rotation cannot be applied', function () {
    [$owner, $job, $image, $uploads] = submittableSheet('II*TIFF-ish-bytes', ['manual_rotation' => 90], 'sheet.tif');

    $this->actingAs($owner)->postJson("/api/digitisation/jobs/{$job->external_job_id}/submit")
        ->assertOk()
        ->assertJsonPath('warnings.0', fn (string $warning) => str_contains($warning, 'sheet.tif'));

    expect($image->refresh()->upright_path)->toBeNull();
    Http::assertSent(fn ($request) => str_starts_with($request->url(), 'http://herbascan-service') && str_contains($request->body(), 'II*TIFF-ish-bytes'));

    File::deleteDirectory($uploads);
});

it('reuses the upright copy on a retry instead of writing it again', function () {
    [$owner, $job, $image, $uploads] = submittableSheet(rotationPng(), ['manual_rotation' => 90]);

    $this->actingAs($owner)->postJson("/api/digitisation/jobs/{$job->external_job_id}/submit")->assertOk();

    // Stand-in for HerbaScan having analysed this exact file: a rewrite on retry would replace the marker.
    File::put("{$uploads}/run/upright_sheet.png", 'ANALYSED-UPRIGHT-COPY');

    ExtractJob::where('job_id', $job->job_id)->update(['progress_step' => 'quality_check_pass']);
    $this->actingAs($owner)->postJson("/api/digitisation/jobs/{$job->external_job_id}/submit")->assertOk();

    expect(File::get("{$uploads}/run/upright_sheet.png"))->toBe('ANALYSED-UPRIGHT-COPY')
        ->and($image->refresh()->upright_path)->toBe('run/upright_sheet.png');
    Http::assertSent(fn ($request) => str_starts_with($request->url(), 'http://ocr-service') && str_contains($request->body(), 'ANALYSED-UPRIGHT-COPY'));

    File::deleteDirectory($uploads);
});

it('refuses a rotation change once the batch is submitted, but still takes an override', function () {
    [$owner, $job, $image, $uploads] = submittableSheet(rotationPng());
    $url = "/api/digitisation/jobs/{$job->external_job_id}/images/{$image->image_id}/correction";

    $this->actingAs($owner)->patchJson($url, ['rotation' => 90])->assertOk()
        ->assertJsonPath('effective_rotation', 90);

    $job->update(['progress_step' => 'quality_check_pass_dual_submitted']);

    $this->actingAs($owner)->patchJson($url, ['rotation' => 180])->assertStatus(422);
    $this->actingAs($owner)->patchJson($url, ['override_decision' => 'accept'])->assertOk();
    expect($image->refresh()->manual_rotation)->toBe(90);

    File::deleteDirectory($uploads);
});

it('serves the upright copy to the review page and turns it no further', function () {
    [$owner, $job, $image, $uploads] = submittableSheet(rotationPng(), ['manual_rotation' => 90, 'review_status' => 'pending', 'analysis_width' => 1, 'analysis_height' => 2, 'components_imported_at' => now()]);

    $this->actingAs($owner)->postJson("/api/digitisation/jobs/{$job->external_job_id}/submit")->assertOk();

    $this->actingAs($owner)->getJson("/api/segmentation-review/{$job->external_job_id}/images/{$image->image_id}")
        ->assertOk()->assertJsonPath('rotation', 0);

    $response = $this->actingAs($owner)->get("/api/segmentation-review/{$job->external_job_id}/images/{$image->image_id}/image");
    $response->assertOk();
    expect(basename($response->baseResponse->getFile()->getPathname()))->toBe('upright_sheet.png');

    File::deleteDirectory($uploads);
});
