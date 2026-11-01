<?php

use App\Http\Controllers\DigitisationResultController;
use App\Models\ExtractJob;
use App\Models\User;
use App\Services\HerbascanService;
use App\Services\ResultProcessingService;

uses(Tests\TestCase::class);

beforeEach(fn() => test()->actingAs(User::factory()->create(['role' => 'senior_botanist'])));

afterEach(fn() => Mockery::close());

function makeResultController(): DigitisationResultController
{
    return new DigitisationResultController(
        Mockery::mock(ResultProcessingService::class),
        Mockery::mock(HerbascanService::class),
    );
}

function makeCompletedJob(array $resultFiles = ['results.csv']): ExtractJob
{
    $job = new class extends ExtractJob {
        protected $casts = [
            'result_files'     => 'array',
            'config_overrides' => 'array',
            'callback_payload' => 'array',
        ];
    };
    $job->status       = 'completed';
    $job->result_files = $resultFiles;
    $job->external_job_id = 'job-uuid';
    return $job;
}

describe('DigitisationResultController::show', function () {
    it('aborts 422 when job cannot import results', function () {
        $job = makeCompletedJob([]);  // no result files
        $job->status = 'running';

        $ctrl = makeResultController();

        expect(fn() => $ctrl->show($job))->toThrow(\Symfony\Component\HttpKernel\Exception\HttpException::class);
    });

    it('returns JSON with records when job is ready', function () {
        $job     = makeCompletedJob();
        $records = [['record_index' => 0, 'data' => ['taxon' => 'Rosa']]];

        $processing = Mockery::mock(ResultProcessingService::class);
        $processing->shouldReceive('preview')->once()->with($job)->andReturn($records);

        $herbascan  = Mockery::mock(HerbascanService::class);
        $ctrl = new DigitisationResultController($processing, $herbascan);

        $response = $ctrl->show($job);

        expect($response->getStatusCode())->toBe(200);
        expect($response->getData(true))->toBe($records);
    });
});

describe('DigitisationResultController::download', function () {
    it('aborts 404 when filename not in result_files', function () {
        $job  = makeCompletedJob(['results.csv']);
        $ctrl = makeResultController();

        expect(fn() => $ctrl->download($job, 'evil.exe'))
            ->toThrow(\Symfony\Component\HttpKernel\Exception\HttpException::class);
    });
});
