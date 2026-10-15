<?php

use App\Jobs\DispatchPcdRetrainJob;
use App\Models\PcdAnnotation;
use App\Models\PcdImage;
use App\Models\PcdRetrainRun;
use App\Models\User;
use App\Services\PcdDatasetExportService;
use App\Services\PcdRetrainRunStateService;
use App\Services\PcdRetrainService;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Factory;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

// End-to-end retrain pipeline with Herbascan faked at the HTTP edge:
// admin POST -> run row -> queued job -> zip export + upload -> Herbascan
// callbacks -> promote/discard. The queue is faked and the job invoked by
// hand so the test sees real queue semantics (failed() hook), not sync's.

const RETRAIN_TOKEN = 'retrain-e2e-secret';

function seedVerifiedSplits(User $uploader): void
{
    foreach (['train', 'val', 'test'] as $split) {
        $image = PcdImage::create([
            'original_filename' => "{$split}.jpg", 'storage_path' => "pcd/{$split}.jpg",
            'width' => 10, 'height' => 10, 'split' => $split,
            'uploaded_by' => $uploader->user_id, 'verified_at' => now(),
        ]);
        PcdAnnotation::create([
            'pcd_image_id' => $image->image_id, 'class_id' => 0,
            'x_center' => 0.5, 'y_center' => 0.5, 'width' => 0.2, 'height' => 0.2,
        ]);
        Storage::disk('s3')->put("pcd/{$split}.jpg", 'fake-jpeg-bytes');
    }
}

function runRetrainJob(PcdRetrainRun $run): void
{
    (new DispatchPcdRetrainJob($run->id))->handle(
        app(PcdDatasetExportService::class),
        app(PcdRetrainService::class),
        app(PcdRetrainRunStateService::class),
    );
}

function herbascanCallback($test, PcdRetrainRun $run, array $body, string $token = RETRAIN_TOKEN)
{
    return $test->postJson(
        "/api/internal/herbascan/pcd-retrain/{$run->external_run_id}/status",
        $body,
        ['Authorization' => "Bearer {$token}"],
    );
}

function newRetrainRun(string $status, array $attrs = []): PcdRetrainRun
{
    return PcdRetrainRun::create(array_merge([
        'external_run_id' => (string) Str::uuid(), 'status' => $status, 'epochs' => 1,
    ], $attrs));
}

// Http::fake stubs match in registration order, so re-faking would keep the old
// stub winning; start from a fresh factory every time.
function fakeHerbascan(array $stubs): void
{
    $factory = new Factory;
    $factory->fake($stubs);
    Http::swap($factory);
}

function leftoverExportZips(): array
{
    return glob(storage_path('app/tmp/pcd-yolo-export-*.zip')) ?: [];
}

beforeEach(function () {
    config()->set('services.herbascan.callback_token', RETRAIN_TOKEN);
    config()->set('services.herbascan.api_key', 'test-key');
    Storage::fake('s3');
    Queue::fake();
});

it('runs the full lifecycle: start -> upload -> callbacks -> completed -> promote', function () {
    $admin = User::factory()->create(['role' => 'admin']);
    seedVerifiedSplits($admin);
    $zipsBefore = count(leftoverExportZips());

    // 1. Admin starts a run from the UI endpoint.
    $this->actingAs($admin)->post('/admin/pcd-retrain', ['epochs' => 1])->assertSessionDoesntHaveErrors();
    Queue::assertPushed(DispatchPcdRetrainJob::class);
    $run = PcdRetrainRun::sole();
    expect($run->status)->toBe('pending')->and($run->triggered_by)->toBe($admin->user_id);

    // 2. Worker picks the job up: exports the zip and uploads it to Herbascan.
    fakeHerbascan(['*/pcd/retrain/upload' => Http::response(['status' => 'accepted'], 202)]);
    runRetrainJob($run);

    Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/api/v1/pcd/retrain/upload')
        && $r->hasHeader('Authorization', 'Bearer test-key')
        && collect($r->data())->contains(fn ($p) => ($p['name'] ?? null) === 'run_id' && $p['contents'] === $run->external_run_id)
        && collect($r->data())->contains(fn ($p) => ($p['name'] ?? null) === 'epochs' && (string) $p['contents'] === '1')
        && collect($r->data())->contains(fn ($p) => ($p['name'] ?? null) === 'dataset'));
    $run->refresh();
    expect($run->status)->toBe('accepted')
        ->and($run->queued_at)->not->toBeNull()
        ->and($run->dataset_export_summary)->toBe(['train' => 1, 'val' => 1, 'test' => 1])
        ->and($run->dataset_image_ids['train'])->toHaveCount(1);
    expect(leftoverExportZips())->toHaveCount($zipsBefore); // temp zip removed

    // 3. Herbascan reports progress, then the final metrics.
    herbascanCallback($this, $run, ['status' => 'running', 'step' => 'baseline_eval'])->assertOk();
    herbascanCallback($this, $run, [
        'status' => 'running', 'step' => 'training', 'epoch' => 1, 'total_epochs' => 1, 'metrics' => ['map50' => 0.5],
    ])->assertOk();
    expect($run->fresh())->status->toBe('running')->step->toBe('training')
        ->progress->toMatchArray(['epoch' => 1, 'total_epochs' => 1]);

    $metrics = ['precision' => 0.8, 'recall' => 0.7, 'map50' => 0.6, 'map50_95' => 0.4, 'image_count' => 3];
    herbascanCallback($this, $run, [
        'status' => 'completed', 'baseline_hash' => str_repeat('a', 64),
        'baseline_metrics' => $metrics, 'candidate_metrics' => $metrics,
        'candidate_weights_path' => 'runs/x/best.pt',
    ])->assertOk();
    $run->refresh();
    expect($run->status)->toBe('completed')
        ->and($run->completed_at)->not->toBeNull()
        ->and($run->baseline_weights_sha256)->toBe(str_repeat('a', 64))
        ->and($run->candidate_metrics['map50'])->toBe(0.6);

    // 4. The admin page reflects it, then the admin promotes.
    $this->actingAs($admin)->get('/admin/pcd-retrain')->assertInertia(fn ($page) => $page
        ->component('admin/pcd_retrain')->where('runs.0.status', 'completed')->where('hasActiveRun', true));

    fakeHerbascan(['*/pcd/retrain/*/promote' => Http::response(['promoted' => true], 200)]);
    $this->actingAs($admin)->post("/admin/pcd-retrain/{$run->id}/promote")->assertSessionDoesntHaveErrors();
    Http::assertSent(fn (Request $r) => str_ends_with($r->url(), "/{$run->external_run_id}/promote")
        && $r['baseline_sha256'] === str_repeat('a', 64));
    expect($run->fresh())->status->toBe('promoted')->promoted_by->toBe($admin->user_id);

    // 5. Terminal: nothing more can move it, and a new run may start.
    herbascanCallback($this, $run, ['status' => 'failed'])->assertOk();
    expect($run->fresh()->status)->toBe('promoted');
    $this->actingAs($admin)->get('/admin/pcd-retrain')->assertInertia(fn ($p) => $p->where('hasActiveRun', false));
});

it('refuses to start while a run is active or a split is empty', function () {
    $admin = User::factory()->create(['role' => 'admin']);

    $this->actingAs($admin)->post('/admin/pcd-retrain', ['epochs' => 1])
        ->assertSessionHasErrors('run');
    expect(session('errors')->first('run'))->toContain('missing: train, val, test');

    seedVerifiedSplits($admin);
    newRetrainRun('running');
    $this->actingAs($admin)->post('/admin/pcd-retrain', ['epochs' => 1])
        ->assertSessionHasErrors('run');
    expect(session('errors')->first('run'))->toContain('already in progress');
    expect(PcdRetrainRun::count())->toBe(1);

    $this->actingAs($admin)->post('/admin/pcd-retrain', ['epochs' => 0])->assertSessionHasErrors('epochs');
    $this->actingAs($admin)->post('/admin/pcd-retrain', ['epochs' => 1001])->assertSessionHasErrors('epochs');
});

it('blocks non-admins from every retrain route', function () {
    $user = User::factory()->create(['role' => 'user']);
    $run = newRetrainRun('completed');

    $this->actingAs($user)->post('/admin/pcd-retrain', ['epochs' => 1])->assertRedirect(route('dashboard'));
    $this->actingAs($user)->post("/admin/pcd-retrain/{$run->id}/promote")->assertRedirect(route('dashboard'));
    $this->actingAs($user)->get('/admin/pcd-retrain')->assertRedirect(route('dashboard'));
    expect($run->fresh()->status)->toBe('completed');
});

it('fails the run (failed() hook) when Herbascan rejects the upload, and a retry can start', function () {
    $admin = User::factory()->create(['role' => 'admin']);
    seedVerifiedSplits($admin);
    $run = app(PcdRetrainService::class)->startRun($admin->user_id, 2);
    fakeHerbascan(['*/pcd/retrain/upload' => Http::response('boom', 500)]);

    $thrown = null;
    try {
        runRetrainJob($run);
    } catch (RuntimeException $e) {
        $thrown = $e;
        (new DispatchPcdRetrainJob($run->id))->failed($e); // what the queue worker does
    }

    expect($thrown)->not->toBeNull();
    expect($run->fresh())->status->toBe('failed')->error_message->toContain('Retrain dispatch failed');

    $this->actingAs($admin)->post("/admin/pcd-retrain/{$run->id}/retry")->assertSessionDoesntHaveErrors();
    expect(PcdRetrainRun::count())->toBe(2)->and(PcdRetrainRun::latest('id')->first()->epochs)->toBe(2);
});

it('recovers from an upload timeout by asking Herbascan, or keeps the failure if it has no record', function () {
    $admin = User::factory()->create(['role' => 'admin']);
    seedVerifiedSplits($admin);

    // Timeout after Herbascan already started: status() says running -> synced.
    $run = app(PcdRetrainService::class)->startRun($admin->user_id);
    fakeHerbascan([
        '*/pcd/retrain/upload' => fn () => throw new ConnectionException('timed out'),
        '*/pcd/retrain/'.$run->external_run_id => Http::response(['status' => 'running', 'step' => 'training']),
    ]);
    runRetrainJob($run);
    expect($run->fresh())->status->toBe('running')->step->toBe('training');

    // Timeout and Herbascan has no record: the original failure stands.
    $run2 = newRetrainRun('pending');
    PcdRetrainRun::whereKey($run->id)->update(['status' => 'failed']);
    fakeHerbascan([
        '*/pcd/retrain/upload' => fn () => throw new ConnectionException('timed out'),
        '*/pcd/retrain/'.$run2->external_run_id => Http::response('nope', 404),
    ]);
    expect(fn () => runRetrainJob($run2))->toThrow(ConnectionException::class);
});

it('handles the Herbascan-failure branches of sync, promote and discard', function () {
    $admin = User::factory()->create(['role' => 'admin']);

    // sync: 404 means Herbascan lost the run -> failed locally.
    $running = newRetrainRun('running');
    fakeHerbascan(['*' => Http::response('gone', 404)]);
    $this->actingAs($admin)->post("/admin/pcd-retrain/{$running->id}/sync")->assertSessionDoesntHaveErrors();
    expect($running->fresh())->status->toBe('failed')->error_message->toContain('not found on Herbascan');

    // sync: a non-404 error leaves the run alone and surfaces the error.
    $running = newRetrainRun('running');
    fakeHerbascan(['*' => Http::response('oops', 500)]);
    $this->actingAs($admin)->post("/admin/pcd-retrain/{$running->id}/sync")->assertSessionHasErrors('run');
    expect($running->fresh()->status)->toBe('running');

    // sync: remote ahead of us walks accepted -> running -> completed legally.
    $accepted = newRetrainRun('accepted');
    PcdRetrainRun::whereNotIn('id', [$accepted->id])->update(['status' => 'failed']);
    fakeHerbascan(['*' => Http::response([
        'status' => 'completed',
        'report' => ['baseline_hash' => str_repeat('b', 64), 'candidate_metrics' => ['map50' => 0.9]],
    ])]);
    $this->actingAs($admin)->post("/admin/pcd-retrain/{$accepted->id}/sync")->assertSessionDoesntHaveErrors();
    expect($accepted->fresh())->status->toBe('completed')->baseline_weights_sha256->toBe(str_repeat('b', 64));

    // promote: Herbascan refusal (e.g. 409 stale baseline) keeps the run completed.
    fakeHerbascan(['*' => Http::response(['detail' => 'stale baseline'], 409)]);
    $this->actingAs($admin)->post("/admin/pcd-retrain/{$accepted->id}/promote")->assertSessionHasErrors('run');
    expect($accepted->fresh())->status->toBe('completed')->promoted_by->toBeNull();

    // discard: best-effort cleanup failing must not block the decision.
    fakeHerbascan(['*' => Http::response('cleanup failed', 500)]);
    $this->actingAs($admin)->post("/admin/pcd-retrain/{$accepted->id}/discard")->assertSessionDoesntHaveErrors();
    expect($accepted->fresh())->status->toBe('discarded');

    // promote / discard only apply to completed runs.
    $this->actingAs($admin)->post("/admin/pcd-retrain/{$accepted->id}/promote")->assertSessionHasErrors('run');
    $this->actingAs($admin)->post("/admin/pcd-retrain/{$accepted->id}/discard")->assertSessionHasErrors('run');
});

it('keeps a running run when Herbascan fails to cancel it, but closes it when Herbascan says 409 (not in progress)', function () {
    $admin = User::factory()->create(['role' => 'admin']);
    $run = newRetrainRun('running');

    fakeHerbascan(['*' => Http::response('boom', 500)]);
    $this->actingAs($admin)->post("/admin/pcd-retrain/{$run->id}/cancel")->assertSessionHasErrors('run');
    expect($run->fresh()->status)->toBe('running');

    fakeHerbascan(['*' => Http::response('not in progress', 409)]);
    $this->actingAs($admin)->post("/admin/pcd-retrain/{$run->id}/cancel")->assertSessionDoesntHaveErrors();
    expect($run->fresh())->status->toBe('failed')->error_message->toBe('Cancelled by admin');
});

it('secures the Herbascan callback endpoint', function () {
    $run = newRetrainRun('accepted');

    herbascanCallback($this, $run, ['status' => 'running'], 'wrong-token')->assertUnauthorized();
    $this->postJson("/api/internal/herbascan/pcd-retrain/{$run->external_run_id}/status", ['status' => 'running'])
        ->assertUnauthorized();
    expect($run->fresh()->status)->toBe('accepted');

    // Unknown run, unknown status and illegal transitions are acknowledged (200) but ignored.
    $this->postJson('/api/internal/herbascan/pcd-retrain/'.Str::uuid().'/status', ['status' => 'running'],
        ['Authorization' => 'Bearer '.RETRAIN_TOKEN])->assertOk();
    herbascanCallback($this, $run, ['status' => 'bogus'])->assertOk();
    herbascanCallback($this, $run, ['status' => 'completed'])->assertOk(); // accepted -> completed is illegal
    herbascanCallback($this, $run, ['status' => 'promoted'])->assertOk();  // callback-unreachable
    expect($run->fresh()->status)->toBe('accepted');

    herbascanCallback($this, $run, ['epoch' => 'x'])->assertStatus(422); // status is required
});
