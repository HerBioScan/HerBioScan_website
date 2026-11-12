<?php

use App\Events\WfoImportStatusUpdated;
use App\Jobs\ProcessWfoImportJob;
use App\Models\User;
use App\Models\WfoImportRun;
use App\Models\WfoName;
use App\Services\WfoGenusFilter;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Queue;

function wfoSourceDir(array $files = ProcessWfoImportJob::REQUIRED_FILES): string
{
    $dir = sys_get_temp_dir().DIRECTORY_SEPARATOR.'wfo-test-'.uniqid();
    File::makeDirectory($dir);
    foreach ($files as $file) {
        File::put($dir.DIRECTORY_SEPARATOR.$file, "ID\n");
    }

    return $dir;
}

function wfoRun(string $dir, ?int $userId = null): WfoImportRun
{
    return WfoImportRun::create([
        'initiated_by' => $userId,
        'source_directory' => $dir,
        'genus' => 'Dipterocarpus',
        'status' => 'pending',
    ]);
}

afterEach(function () {
    foreach (glob(sys_get_temp_dir().DIRECTORY_SEPARATOR.'wfo-test-*') ?: [] as $dir) {
        File::deleteDirectory($dir);
    }
    Mockery::close();
});

describe('WfoImportController', function () {
    beforeEach(function () {
        $this->admin = User::factory()->create(['role' => 'admin']);
    });

    it('shows current counts and recent runs to an admin', function () {
        WfoName::create(['id' => 'wfo-1', 'scientific_name' => 'Dipterocarpus alatus', 'rank' => 'species']);
        wfoRun('/somewhere', $this->admin->user_id);

        $this->actingAs($this->admin)->withoutVite()->get('/admin/wfo-import')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->component('admin/wfo_import')
                ->where('currentCounts.names', 1)
                ->has('runs', 1)
                ->where('runs.0.initiatedBy', $this->admin->name)
                ->where('runs.0.status', 'pending'));
    });

    it('requires a source directory', function () {
        $this->actingAs($this->admin)->post('/admin/wfo-import', [])->assertSessionHasErrors('source_directory');
    });

    it('rejects a directory that does not exist and starts nothing', function () {
        Queue::fake();

        $this->actingAs($this->admin)->post('/admin/wfo-import', ['source_directory' => '/no/such/dir'])
            ->assertSessionHasErrors('source_directory');

        expect(WfoImportRun::count())->toBe(0);
        Queue::assertNothingPushed();
    });

    it('names the missing files when the directory is incomplete', function () {
        Queue::fake();
        $dir = wfoSourceDir(['name.tsv', 'taxon.tsv']);

        $response = $this->actingAs($this->admin)->post('/admin/wfo-import', ['source_directory' => $dir]);

        $response->assertSessionHasErrors('source_directory');
        expect(session('errors')->first('source_directory'))
            ->toContain('synonym.tsv')->toContain('reference.tsv')->toContain('typematerial.tsv');
        expect(WfoImportRun::count())->toBe(0);
        Queue::assertNothingPushed();
    });

    it('creates a pending run for the initiating admin and queues the job', function () {
        Queue::fake();
        $dir = wfoSourceDir();

        $this->actingAs($this->admin)->post('/admin/wfo-import', ['source_directory' => $dir.DIRECTORY_SEPARATOR])
            ->assertSessionHasNoErrors();

        $run = WfoImportRun::sole();
        expect($run->status)->toBe('pending')
            ->and($run->initiated_by)->toBe($this->admin->user_id)
            ->and($run->genus)->toBe('Dipterocarpus')
            ->and($run->source_directory)->toBe($dir); // trailing separator trimmed
        Queue::assertPushed(ProcessWfoImportJob::class, fn ($job) => $job->runId === $run->id);
    });

    it('is closed to botanists and guests', function () {
        Queue::fake();
        $botanist = User::factory()->create(['role' => 'senior_botanist']);

        $this->actingAs($botanist)->post('/admin/wfo-import', ['source_directory' => wfoSourceDir()])->assertRedirect();
        expect(WfoImportRun::count())->toBe(0);
        Queue::assertNothingPushed();

        auth()->logout();
        $this->post('/admin/wfo-import', ['source_directory' => wfoSourceDir()])->assertRedirect();
        expect(WfoImportRun::count())->toBe(0);
    });
});

describe('ProcessWfoImportJob', function () {
    beforeEach(function () {
        Event::fake([WfoImportStatusUpdated::class]);
    });

    it('ignores a run that no longer exists', function () {
        (new ProcessWfoImportJob(999999))->handle();

        Event::assertNothingDispatched();
    });

    it('fails the run and names the files when the source directory is incomplete', function () {
        $run = wfoRun(wfoSourceDir(['name.tsv']), User::factory()->create()->user_id);
        Artisan::shouldReceive('call')->never();

        (new ProcessWfoImportJob($run->id))->handle();

        $run->refresh();
        expect($run->status)->toBe('failed')
            ->and($run->error_message)->toContain('Missing required file(s)')->toContain('taxon.tsv')
            ->and($run->completed_at)->not->toBeNull();
        Event::assertDispatched(WfoImportStatusUpdated::class, fn ($e) => $e->broadcastWith()['status'] === 'failed');
    });

    it('fails the run when the source directory is gone', function () {
        $run = wfoRun('/no/such/dir');

        (new ProcessWfoImportJob($run->id))->handle();

        expect($run->fresh()->status)->toBe('failed');
    });

    it('wraps a genus-filter error and never reaches the import', function () {
        $run = wfoRun(wfoSourceDir());
        $filter = Mockery::mock(WfoGenusFilter::class);
        $filter->shouldReceive('filter')->once()->andThrow(new RuntimeException('bad tsv'));
        app()->instance(WfoGenusFilter::class, $filter);
        Artisan::shouldReceive('call')->never();

        (new ProcessWfoImportJob($run->id))->handle();

        expect($run->fresh())
            ->status->toBe('failed')
            ->error_message->toBe('Genus filtering failed: bad tsv');
    });

    it('fails the run with the command output when wfo:import exits non-zero', function () {
        $run = wfoRun(wfoSourceDir());
        $filter = Mockery::mock(WfoGenusFilter::class);
        $filter->shouldReceive('filter')->once()->andReturn([]);
        app()->instance(WfoGenusFilter::class, $filter);
        Artisan::shouldReceive('call')->once()->with('wfo:import', Mockery::type('array'))->andReturn(1);
        Artisan::shouldReceive('output')->once()->andReturn("Import failed, rolled back: boom\n");

        (new ProcessWfoImportJob($run->id))->handle();

        expect($run->fresh())
            ->status->toBe('failed')
            ->error_message->toBe('wfo:import failed: Import failed, rolled back: boom');
    });

    it('walks filtering, importing, completed and records the table counts', function () {
        $user = User::factory()->create();
        $run = wfoRun(wfoSourceDir(), $user->user_id);
        WfoName::create(['id' => 'wfo-1', 'scientific_name' => 'Dipterocarpus alatus', 'rank' => 'species']);

        $filter = Mockery::mock(WfoGenusFilter::class);
        $filter->shouldReceive('filter')->once()
            ->withArgs(fn ($in, $out, $genus) => $in === $run->source_directory && $genus === 'Dipterocarpus' && str_contains($out, "wfo_import/{$run->id}"))
            ->andReturn([]);
        app()->instance(WfoGenusFilter::class, $filter);
        Artisan::shouldReceive('call')->once()->with('wfo:import', Mockery::type('array'))->andReturn(0);

        (new ProcessWfoImportJob($run->id))->handle();

        $run->refresh();
        expect($run->status)->toBe('completed')
            ->and($run->name_count)->toBe(1)
            ->and($run->taxon_count)->toBe(0)
            ->and($run->error_message)->toBeNull()
            ->and($run->started_at)->not->toBeNull()
            ->and($run->completed_at)->not->toBeNull();

        $statuses = [];
        Event::assertDispatched(WfoImportStatusUpdated::class, function ($e) use (&$statuses) {
            $statuses[] = $e->broadcastWith()['status'];

            return true;
        });
        expect($statuses)->toBe(['filtering', 'importing', 'completed']);
    });

    it('does not broadcast for a run with no initiating user', function () {
        $run = wfoRun(wfoSourceDir(['name.tsv']), null);

        (new ProcessWfoImportJob($run->id))->handle();

        expect($run->fresh()->status)->toBe('failed');
        Event::assertNothingDispatched();
    });

    it('still records the outcome when broadcasting throws', function () {
        Event::fake([WfoImportStatusUpdated::class]);
        $run = wfoRun(wfoSourceDir(['name.tsv']), User::factory()->create()->user_id);
        Event::listen(WfoImportStatusUpdated::class, fn () => throw new RuntimeException('reverb down'));

        (new ProcessWfoImportJob($run->id))->handle();

        expect($run->fresh()->status)->toBe('failed');
    });
});
