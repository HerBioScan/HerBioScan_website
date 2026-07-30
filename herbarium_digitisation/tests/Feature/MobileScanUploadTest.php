<?php

use App\Jobs\DispatchImageQualityCheckJob;
use App\Models\ExtractJob;
use App\Models\ExtractJobImage;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\URL;

function mintScanLink(User $user): string
{
    return URL::temporarySignedRoute('mobile.scan', now()->addMinutes(60), [
        'uid' => $user->getAuthIdentifier(),
    ]);
}

it('rejects an unsigned request to the scan page', function () {
    $this->get('/scan')->assertForbidden();
    $this->post('/scan')->assertForbidden();
});

it('rejects an expired signed link', function () {
    $user = User::factory()->create();

    $expiredUrl = URL::temporarySignedRoute('mobile.scan', now()->subMinute(), [
        'uid' => $user->getAuthIdentifier(),
    ]);

    $this->get($expiredUrl)->assertForbidden();
});

it('shows the capture form for a validly signed link', function () {
    $user = User::factory()->create();

    $response = $this->get(mintScanLink($user));

    $response->assertOk();
    $response->assertSee('Upload specimen photos');
});

it('creates one job with multiple images from a batch submission', function () {
    Queue::fake();

    $user = User::factory()->create();
    $url = mintScanLink($user);

    $response = $this->post($url, [
        'run_name' => 'Phone batch',
        'files' => [
            UploadedFile::fake()->image('leaf1.jpg'),
            UploadedFile::fake()->image('leaf2.jpg'),
        ],
    ]);

    $response->assertOk();
    $response->assertSee('queued for quality check');

    expect(ExtractJob::count())->toBe(1);

    $job = ExtractJob::first();
    expect($job->user_id)->toBe($user->getAuthIdentifier());
    expect($job->job_name)->toBe('Phone batch');
    expect($job->progress_step)->toBe('quality_check_queued');
    expect($job->iqc_status)->toBe('queued');
    expect(ExtractJobImage::where('job_id', $job->job_id)->count())->toBe(2);

    Queue::assertPushedOn('iqc', DispatchImageQualityCheckJob::class);
    Queue::assertPushed(DispatchImageQualityCheckJob::class, 1);
});

it('accepts a blank batch name and falls back to a default job name', function () {
    Queue::fake();

    $user = User::factory()->create();
    $url = mintScanLink($user);

    $response = $this->post($url, [
        'run_name' => '',
        'files' => [
            UploadedFile::fake()->image('leaf1.jpg'),
        ],
    ]);

    $response->assertOk();
    $response->assertSee('queued for quality check');

    $job = ExtractJob::first();
    expect($job)->not->toBeNull();
    expect($job->job_name)->toStartWith('Phone scan ');
    expect($job->progress_step)->toBe('quality_check_queued');
});

it('rejects a file over the configured size cap', function () {
    Queue::fake();

    $user = User::factory()->create();
    $url = mintScanLink($user);

    $response = $this->post($url, [
        'files' => [
            UploadedFile::fake()->image('too-big.jpg')->size(102401),
        ],
    ]);

    $response->assertSessionHasErrors('files.0');
    expect(ExtractJob::count())->toBe(0);
});
