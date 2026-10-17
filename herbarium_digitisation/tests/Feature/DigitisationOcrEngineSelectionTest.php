<?php

use App\Models\ExtractJob;
use App\Services\UploadStorageService;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Http;
use App\Models\User;

// The digitisation routes require a signed-in user. Ownership is not checked on them, so any user will do.
beforeEach(fn () => $this->actingAs(User::factory()->create()));

function createReadySubmissionJob(string $externalJobId): ExtractJob
{
    $job = ExtractJob::create([
        'external_job_id' => $externalJobId,
        'job_name' => 'GLM Only Test',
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

it('submits to the ocr gateway without engine selection fields and stores glm', function () {
    config()->set('services.ocr_pipeline.url', 'http://ocr.test');
    config()->set('services.herbascan.url', 'http://herbascan.test');
    config()->set('services.ocr_pipeline.callback_base_url', 'http://laravel.test:8000/api/internal/ocr/jobs');

    Http::fake([
        'http://ocr.test/*' => Http::response(['status' => 'accepted'], 200),
        'http://herbascan.test/*' => Http::response(['status' => 'accepted'], 200),
    ]);

    $job = createReadySubmissionJob('job-glm-only-001');

    $this->postJson("/api/digitisation/jobs/{$job->external_job_id}/submit")
        ->assertOk()
        ->assertJsonMissingPath('ocr_engine')
        ->assertJsonMissingPath('ocr_fallback_policy');

    expect($job->refresh()->ocr_engine)->toBe('glm');

    Http::assertSent(function ($request) {
        $body = $request->body();

        return str_starts_with($request->url(), 'http://ocr.test/')
            && !str_contains($body, 'name="ocr_engine"')
            && !str_contains($body, 'name="fallback_policy"')
            && str_contains($body, 'name="callback_base_url"')
            && str_contains($body, "\r\n\r\nhttp://laravel.test:8000/api/internal/ocr/jobs\r\n");
    });
});
