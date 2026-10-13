<?php

use App\Jobs\DispatchImageQualityCheckJob;
use App\Models\ExtractJob;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;

function chunkPost(User $user, array $extra = [], int $files = 2)
{
    return test()->actingAs($user)->postJson('/digitisation', $extra + [
        'run_name' => 'Big batch',
        'files' => array_map(
            fn ($i) => UploadedFile::fake()->image("leaf{$i}.jpg"),
            range(1, $files),
        ),
    ]);
}

it('appends chunks to one job and starts IQC only on the last chunk', function () {
    Queue::fake();
    $user = User::factory()->create();

    $first = chunkPost($user, ['finalize' => false])->assertOk();
    $jobId = $first->json('job_id');

    $job = ExtractJob::where('external_job_id', $jobId)->first();
    expect($job->iqc_status)->toBe('pending');
    Queue::assertNotPushed(DispatchImageQualityCheckJob::class);

    chunkPost($user, ['job_id' => $jobId, 'finalize' => false], 3)->assertOk();
    chunkPost($user, ['job_id' => $jobId, 'finalize' => true], 1)->assertOk();

    expect(ExtractJob::count())->toBe(1);
    expect($job->images()->count())->toBe(6);
    Queue::assertPushed(DispatchImageQualityCheckJob::class, 1);
});

it('starts IQC for a plain single post as before', function () {
    Queue::fake();

    chunkPost(User::factory()->create())->assertOk();

    Queue::assertPushed(DispatchImageQualityCheckJob::class, 1);
});

it('refuses to append to another user\'s job or one that already started', function () {
    Queue::fake();
    $owner = User::factory()->create();

    $jobId = chunkPost($owner)->json('job_id'); // finalized -> iqc queued

    chunkPost($owner, ['job_id' => $jobId])->assertNotFound();
    chunkPost(User::factory()->create(), ['job_id' => $jobId])->assertNotFound();
});

it('rejects more than 10 files per request', function () {
    chunkPost(User::factory()->create(), [], 11)->assertUnprocessable();
});
