<?php

use App\Models\ExtractJob;
use App\Services\DigitisationJobStateService;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Log;

uses(Tests\TestCase::class);

afterEach(fn() => Mockery::close());

function makeService(): DigitisationJobStateService
{
    return new DigitisationJobStateService();
}

function makeJob(string $status): ExtractJob
{
    $job = new class extends ExtractJob {
        protected $casts = [
            'result_files'     => 'array',
            'config_overrides' => 'array',
            'callback_payload' => 'array',
        ];

        public function save(array $options = []): bool { return true; }
    };
    $job->status = $status;
    $job->external_job_id = 'test-job-uuid';
    return $job;
}

describe('DigitisationJobStateService::normalizeStatus', function () {
    it('maps known external statuses correctly', function (string $external, string $expected) {
        $svc = makeService();
        expect($svc->normalizeStatus($external))->toBe($expected);
    })->with([
        ['pending', 'pending'],
        ['accepted', 'accepted'],
        ['running', 'running'],
        ['completed', 'completed'],
        ['failed', 'failed'],
        ['cancel_requested', 'failed'],
    ]);

    it('returns null for unknown status', function () {
        Log::shouldReceive('warning')->once();
        expect(makeService()->normalizeStatus('unknown_xyz'))->toBeNull();
    });
});

describe('DigitisationJobStateService::transition', function () {
    it('returns false when job is already terminal', function () {
        Event::fake();
        $job = makeJob('completed');
        $result = makeService()->transition($job, 'running');
        expect($result)->toBeFalse();
    });

    it('returns false for illegal backwards transition', function () {
        Event::fake();
        Log::shouldReceive('warning')->once();
        $job = makeJob('running');
        $result = makeService()->transition($job, 'pending');
        expect($result)->toBeFalse();
    });

    it('applies transition and returns true for valid forward move', function () {
        Event::fake();
        $job = makeJob('pending');
        $job->progress_step = null;

        // Mock save so no DB call
        $result = makeService()->transition($job, 'accepted');
        expect($result)->toBeTrue();
        expect($job->status)->toBe('accepted');
    });

    it('sets success to SUCCESS on completed transition', function () {
        Event::fake();
        $job = makeJob('running');
        makeService()->transition($job, 'completed');
        expect($job->success)->toBe('SUCCESS');
    });

    it('sets success to FAILED on failed transition', function () {
        Event::fake();
        $job = makeJob('running');
        makeService()->transition($job, 'failed');
        expect($job->success)->toBe('FAILED');
    });
});
