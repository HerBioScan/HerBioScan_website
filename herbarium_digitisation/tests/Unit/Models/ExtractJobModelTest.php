<?php

use App\Models\ExtractJob;

uses(Tests\TestCase::class);

// Anonymous subclass strips datetime casts to avoid DB connection in unit context
function makeExtractJob(array $attrs = []): ExtractJob
{
    $job = new class extends ExtractJob {
        protected $casts = [
            'result_files'       => 'array',
            'iqc_summary'        => 'array',
            'config_overrides'   => 'array',
            'callback_payload'   => 'array',
            'accepted_images_count' => 'integer',
            'rejected_images_count' => 'integer',
        ];
    };
    foreach ($attrs as $k => $v) {
        $job->$k = $v;
    }
    return $job;
}

describe('ExtractJob::isTerminal', function () {
    it('returns true for completed', function () {
        expect(makeExtractJob(['status' => 'completed'])->isTerminal())->toBeTrue();
    });

    it('returns true for failed', function () {
        expect(makeExtractJob(['status' => 'failed'])->isTerminal())->toBeTrue();
    });

    it('returns false for running', function () {
        expect(makeExtractJob(['status' => 'running'])->isTerminal())->toBeFalse();
    });

    it('returns false for pending', function () {
        expect(makeExtractJob(['status' => 'pending'])->isTerminal())->toBeFalse();
    });
});

describe('ExtractJob::canImportResults', function () {
    it('returns true when completed and result_files set', function () {
        expect(makeExtractJob([
            'status' => 'completed',
            'result_files' => ['results.csv'],
        ])->canImportResults())->toBeTrue();
    });

    it('returns false when completed but result_files empty', function () {
        expect(makeExtractJob([
            'status' => 'completed',
            'result_files' => [],
        ])->canImportResults())->toBeFalse();
    });

    it('returns false when not completed', function () {
        expect(makeExtractJob([
            'status' => 'running',
            'result_files' => ['results.csv'],
        ])->canImportResults())->toBeFalse();
    });

    it('returns false when result_files is null', function () {
        expect(makeExtractJob([
            'status' => 'completed',
            'result_files' => null,
        ])->canImportResults())->toBeFalse();
    });
});

describe('ExtractJob::hasImportedResults', function () {
    it('returns true when results_imported_at is set', function () {
        expect(makeExtractJob(['results_imported_at' => '2024-01-01 00:00:00'])->hasImportedResults())->toBeTrue();
    });

    it('returns false when results_imported_at is null', function () {
        expect(makeExtractJob(['results_imported_at' => null])->hasImportedResults())->toBeFalse();
    });
});

describe('ExtractJob fillable and casts', function () {
    it('fillable includes expected fields', function () {
        $job = new ExtractJob();
        expect($job->getFillable())->toContain('external_job_id', 'status', 'iqc_status', 'ocr_status', 'user_id');
    });

    it('casts result_files as array', function () {
        $job = new ExtractJob();
        expect($job->getCasts())->toHaveKey('result_files', 'array');
    });
});
