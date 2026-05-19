<?php

use App\Models\DigitisationJob;

// ─── isTerminal ───────────────────────────────────────────────────────────────

test('isTerminal returns true for completed status', function () {
    $job = new DigitisationJob(['status' => 'completed']);
    expect($job->isTerminal())->toBeTrue();
});

test('isTerminal returns true for failed status', function () {
    $job = new DigitisationJob(['status' => 'failed']);
    expect($job->isTerminal())->toBeTrue();
});

test('isTerminal returns false for pending status', function () {
    $job = new DigitisationJob(['status' => 'pending']);
    expect($job->isTerminal())->toBeFalse();
});

test('isTerminal returns false for processing status', function () {
    $job = new DigitisationJob(['status' => 'processing']);
    expect($job->isTerminal())->toBeFalse();
});

test('isTerminal returns false for accepted status', function () {
    $job = new DigitisationJob(['status' => 'accepted']);
    expect($job->isTerminal())->toBeFalse();
});

// ─── canImportResults ────────────────────────────────────────────────────────

test('canImportResults returns true only when status is completed', function () {
    $job = new DigitisationJob(['status' => 'completed']);
    expect($job->canImportResults())->toBeTrue();
});

test('canImportResults returns false for failed status', function () {
    $job = new DigitisationJob(['status' => 'failed']);
    expect($job->canImportResults())->toBeFalse();
});

test('canImportResults returns false for pending status', function () {
    $job = new DigitisationJob(['status' => 'pending']);
    expect($job->canImportResults())->toBeFalse();
});

test('canImportResults returns false for processing status', function () {
    $job = new DigitisationJob(['status' => 'processing']);
    expect($job->canImportResults())->toBeFalse();
});

// ─── hasImportedResults ───────────────────────────────────────────────────────

test('hasImportedResults returns false when results_imported_at is null', function () {
    $job = new DigitisationJob();
    $job->results_imported_at = null;
    expect($job->hasImportedResults())->toBeFalse();
});

test('hasImportedResults returns true when results_imported_at is set', function () {
    // Anonymous subclass drops datetime casts to avoid DB connection lookup in unit context.
    $job = new class extends DigitisationJob {
        protected $casts = [
            'result_files'     => 'array',
            'config_overrides' => 'array',
            'callback_payload' => 'array',
        ];
    };
    $job->results_imported_at = '2024-01-01 00:00:00';
    expect($job->hasImportedResults())->toBeTrue();
});
