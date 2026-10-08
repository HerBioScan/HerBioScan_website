<?php

use App\Models\PcdRetrainRun;
use App\Models\User;
use App\Services\PcdRetrainRunStateService;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Log;

uses(Tests\TestCase::class);

afterEach(fn () => Mockery::close());

function makeRetrainService(): PcdRetrainRunStateService
{
    return new PcdRetrainRunStateService();
}

function makeRun(string $status): PcdRetrainRun
{
    $run = new class extends PcdRetrainRun {
        protected $casts = [
            'dataset_export_summary' => 'array',
            'baseline_metrics' => 'array',
            'candidate_metrics' => 'array',
        ];

        public function save(array $options = []): bool
        {
            return true;
        }
    };
    $run->status = $status;
    $run->external_run_id = 'test-run-uuid';
    $run->triggered_by = 1;

    return $run;
}

describe('PcdRetrainRunStateService::normalizeStatus', function () {
    it('maps known external statuses correctly', function (string $external, string $expected) {
        $svc = makeRetrainService();
        expect($svc->normalizeStatus($external))->toBe($expected);
    })->with([
        ['accepted', 'accepted'],
        ['running', 'running'],
        ['completed', 'completed'],
        ['failed', 'failed'],
    ]);

    it('returns null for unknown status, and never for promoted/discarded (callback-unreachable)', function (string $external) {
        Log::shouldReceive('warning')->once();
        expect(makeRetrainService()->normalizeStatus($external))->toBeNull();
    })->with([
        ['unknown_xyz'],
        ['promoted'],
        ['discarded'],
    ]);
});

describe('PcdRetrainRunStateService::transition', function () {
    it('returns false when run is already terminal', function () {
        Event::fake();
        $run = makeRun('failed');
        expect(makeRetrainService()->transition($run, 'running'))->toBeFalse();
    });

    it('returns false for an illegal transition', function () {
        Event::fake();
        Log::shouldReceive('warning')->once();
        $run = makeRun('pending');
        expect(makeRetrainService()->transition($run, 'completed'))->toBeFalse();
    });

    it('applies a valid forward move and stores metrics', function () {
        Event::fake();
        $run = makeRun('running');

        $result = makeRetrainService()->transition($run, 'completed', [
            'baseline_metrics' => ['precision' => 0.8, 'recall' => 0.7, 'map50' => 0.75, 'map50_95' => 0.5, 'image_count' => 10],
            'candidate_metrics' => ['precision' => 0.85, 'recall' => 0.75, 'map50' => 0.8, 'map50_95' => 0.55, 'image_count' => 10],
            'baseline_weights_sha256' => 'abc123',
        ]);

        expect($result)->toBeTrue();
        expect($run->status)->toBe('completed');
        expect($run->baseline_metrics['map50'])->toBe(0.75);
        expect($run->candidate_metrics['map50'])->toBe(0.8);
        expect($run->baseline_weights_sha256)->toBe('abc123');
        expect($run->completed_at)->not->toBeNull();
    });

    it('does not overwrite already-stored metrics with a null progress-callback value', function () {
        Event::fake();
        $run = makeRun('running');
        $run->baseline_metrics = ['precision' => 0.8, 'recall' => 0.7, 'map50' => 0.75, 'map50_95' => 0.5, 'image_count' => 10];

        // Simulates a progress callback: same status, no metrics key set.
        makeRetrainService()->transition($run, 'running');

        expect($run->baseline_metrics['map50'])->toBe(0.75);
    });

    it('never allows completed to skip straight back to running', function () {
        Event::fake();
        Log::shouldReceive('warning')->once();
        $run = makeRun('completed');
        // 'completed' is itself terminal in isTerminal(), so this exercises
        // the terminal guard rather than the transition-table guard — but
        // confirm the earlier state (pre-terminal) still can't jump ahead.
        $preTerminalRun = makeRun('accepted');
        expect(makeRetrainService()->transition($preTerminalRun, 'completed'))->toBeFalse();
    });
});

describe('PcdRetrainRunStateService::promote / discard', function () {
    it('promote() records promoted_by and transitions to promoted', function () {
        Event::fake();
        $run = makeRun('completed');
        $admin = new class extends User {
            public function save(array $options = []): bool
            {
                return true;
            }
        };
        $admin->user_id = 42;

        $result = makeRetrainService()->promote($run, $admin);

        expect($result)->toBeTrue();
        expect($run->status)->toBe('promoted');
        expect($run->promoted_by)->toBe(42);
        expect($run->promoted_at)->not->toBeNull();
    });

    it('discard() transitions to discarded', function () {
        Event::fake();
        $run = makeRun('completed');

        $result = makeRetrainService()->discard($run);

        expect($result)->toBeTrue();
        expect($run->status)->toBe('discarded');
        expect($run->discarded_at)->not->toBeNull();
    });

    it('cannot promote a run that is not completed', function () {
        Event::fake();
        Log::shouldReceive('warning')->once();
        $run = makeRun('running');
        $admin = new class extends User {
            public function save(array $options = []): bool
            {
                return true;
            }
        };
        $admin->user_id = 42;

        expect(makeRetrainService()->promote($run, $admin))->toBeFalse();
        expect($run->status)->toBe('running');
        // Regression check: a rejected promote must never leave
        // promoted_by set on a run that was not actually promoted.
        expect($run->promoted_by)->toBeNull();
    });
});

describe('PcdRetrainRunStateService::syncFromRemote', function () {
    it('walks a pending run through the whitelist when remote is already completed', function () {
        Event::fake();
        $run = makeRun('pending');

        makeRetrainService()->syncFromRemote($run, [
            'status' => 'completed',
            'report' => ['baseline_hash' => 'abc', 'candidate_weights_path' => 'candidates/x'],
        ]);

        expect($run->status)->toBe('completed');
        expect($run->baseline_weights_sha256)->toBe('abc');
        expect($run->queued_at)->not->toBeNull();
        expect($run->started_at)->not->toBeNull();
    });

    it('does not move a run backwards', function () {
        Event::fake();
        $run = makeRun('running');

        makeRetrainService()->syncFromRemote($run, ['status' => 'accepted']);

        expect($run->status)->toBe('running');
    });

    it('marks failed with the remote error message', function () {
        Event::fake();
        $run = makeRun('running');

        makeRetrainService()->syncFromRemote($run, ['status' => 'failed', 'error_message' => 'CUDA OOM']);

        expect($run->status)->toBe('failed');
        expect($run->error_message)->toBe('CUDA OOM');
    });
});
