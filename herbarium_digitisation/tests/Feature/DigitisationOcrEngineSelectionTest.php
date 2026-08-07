<?php

use App\Models\ExtractJob;
use App\Services\UploadStorageService;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Http;

function createReadySubmissionJob(string $externalJobId): ExtractJob
{
    $job = ExtractJob::create([
        'external_job_id' => $externalJobId,
        'job_name' => 'Engine Selection Test',
        'status' => 'accepted',
        'iqc_status' => 'completed',
        'progress_step' => 'quality_check_completed',
        'ocr_status' => 'pending',
    ]);

    $storedPath = "{$externalJobId}/leaf_1.png";
    $absolutePath = app(UploadStorageService::class)->absolutePath($storedPath);

    File::ensureDirectoryExists(dirname($absolutePath));
    File::put($absolutePath, 'image-bytes');

    $job->images()->create([
        'original_filename' => 'leaf_1.png',
        'stored_path' => $storedPath,
        'iqc_status' => 'completed',
        'iqc_decision' => 'accept',
        'accepted_for_submission' => true,
    ]);

    return $job;
}

it('stores selected ocr engine and forwards it to the ocr gateway on submit', function () {
    config()->set('services.ocr_pipeline.url', 'http://ocr.test');
    config()->set('services.herbascan.url', 'http://herbascan.test');
    config()->set('services.ocr_pipeline.callback_base_url', 'http://laravel.test:8000/api/internal/ocr/jobs');
    config()->set('services.ocr_pipeline.default_engine', 'tesseract');
    config()->set('services.ocr_pipeline.fallback_policy', 'per_image');
    config()->set('services.ocr_pipeline.engines', ['tesseract', 'qwen']);

    Http::fake([
        'http://ocr.test/*' => Http::response(['status' => 'accepted'], 200),
        'http://herbascan.test/*' => Http::response(['status' => 'accepted'], 200),
    ]);

    $job = createReadySubmissionJob('job-engine-selected-001');

    $response = $this->postJson("/api/digitisation/jobs/{$job->external_job_id}/submit", [
        'ocr_engine' => 'qwen',
    ]);

    $response->assertOk()
        ->assertJsonPath('ocr_engine', 'qwen')
        ->assertJsonPath('ocr_fallback_policy', 'per_image');

    expect($job->refresh()->ocr_engine)->toBe('qwen');

    Http::assertSent(function ($request) {
        $body = $request->body();

        return str_starts_with($request->url(), 'http://ocr.test/')
            && str_contains($body, 'name="ocr_engine"')
            && str_contains($body, "\r\n\r\nqwen\r\n")
            && str_contains($body, 'name="fallback_policy"')
            && str_contains($body, "\r\n\r\nper_image\r\n")
            && str_contains($body, 'name="callback_base_url"')
            && str_contains($body, "\r\n\r\nhttp://laravel.test:8000/api/internal/ocr/jobs\r\n");
    });
});

it('uses configured default ocr engine when submit payload omits one', function () {
    config()->set('services.ocr_pipeline.url', 'http://ocr.test');
    config()->set('services.herbascan.url', 'http://herbascan.test');
    config()->set('services.ocr_pipeline.default_engine', 'qwen');
    config()->set('services.ocr_pipeline.fallback_policy', 'none');
    config()->set('services.ocr_pipeline.engines', ['tesseract', 'qwen']);

    Http::fake([
        'http://ocr.test/*' => Http::response(['status' => 'accepted'], 200),
        'http://herbascan.test/*' => Http::response(['status' => 'accepted'], 200),
    ]);

    $job = createReadySubmissionJob('job-engine-default-001');

    $response = $this->postJson("/api/digitisation/jobs/{$job->external_job_id}/submit");

    $response->assertOk()
        ->assertJsonPath('ocr_engine', 'qwen')
        ->assertJsonPath('ocr_fallback_policy', 'none');

    expect($job->refresh()->ocr_engine)->toBe('qwen');

    Http::assertSent(function ($request) {
        $body = $request->body();

        return str_starts_with($request->url(), 'http://ocr.test/')
            && str_contains($body, 'name="ocr_engine"')
            && str_contains($body, "\r\n\r\nqwen\r\n")
            && str_contains($body, 'name="fallback_policy"')
            && str_contains($body, "\r\n\r\nnone\r\n");
    });
});

it('rejects unsupported ocr engine values', function () {
    config()->set('services.ocr_pipeline.url', 'http://ocr.test');
    config()->set('services.herbascan.url', 'http://herbascan.test');
    config()->set('services.ocr_pipeline.default_engine', 'tesseract');
    config()->set('services.ocr_pipeline.fallback_policy', 'per_image');
    config()->set('services.ocr_pipeline.engines', ['tesseract', 'qwen']);

    Http::fake([
        'http://ocr.test/*' => Http::response(['status' => 'accepted'], 200),
        'http://herbascan.test/*' => Http::response(['status' => 'accepted'], 200),
    ]);

    $job = createReadySubmissionJob('job-engine-invalid-001');

    $response = $this->postJson("/api/digitisation/jobs/{$job->external_job_id}/submit", [
        'ocr_engine' => 'unknown_engine',
    ]);

    $response->assertStatus(422)
        ->assertJsonPath('message', 'Invalid OCR engine selected.');

    Http::assertNothingSent();
});
