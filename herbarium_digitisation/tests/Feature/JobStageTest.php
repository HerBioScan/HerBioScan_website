<?php

use App\Models\ExtractJob;
use App\Models\HerbariumSheets;
use App\Models\User;

// The Jobs page filter pills (SQL, DigitisationController::JOB_CATEGORY_SQL) and the card badge
// (jobStage() in resources/js/lib/workflow-progress.ts) must agree on a job's stage.
beforeEach(fn () => $this->actingAs(User::factory()->create(['role' => 'senior_botanist'])));

function stageJob(string $id, array $attributes = []): ExtractJob
{
    return ExtractJob::create(array_merge([
        'external_job_id' => $id,
        'job_name' => $id,
        'status' => 'completed',
        'iqc_status' => 'completed',
        'ocr_status' => 'completed',
        'ocr_progress_step' => 'ocr_completed',
        'progress_step' => 'quality_check_pass_dual_submitted',
    ], $attributes));
}

function stageImage(ExtractJob $job, array $attributes = [])
{
    $image = $job->images()->create([
        'original_filename' => 'sheet.png',
        'stored_path' => "{$job->external_job_id}/sheet.png",
        'iqc_status' => 'completed',
        'iqc_decision' => 'accept',
        'accepted_for_submission' => true,
    ]);
    $image->forceFill($attributes)->save();

    return $image;
}

function stageOf(string $id): string
{
    foreach (['pending_start', 'in_progress', 'in_review', 'completed', 'failed'] as $filter) {
        $ids = collect(test()->getJson("/api/digitisation/jobs?per_page=50&filter={$filter}")->json('data'))->pluck('job_id');
        if ($ids->contains($id)) {
            return $filter;
        }
    }

    return 'none';
}

it('puts every job in exactly one stage, matching the front-end rule', function () {
    // Waiting to be started.
    stageJob('j-pending', ['status' => 'accepted', 'ocr_status' => 'pending', 'ocr_progress_step' => null, 'progress_step' => 'quality_check_pass_waiting_submission']);
    // Submitted, still running.
    stageJob('j-running', ['status' => 'running', 'ocr_status' => 'running', 'ocr_progress_step' => 'ocr_running']);
    // Both services failed/failed.
    stageJob('j-failed', ['ocr_status' => 'failed']);
    // Done, but nothing saved.
    $unsaved = stageJob('j-unsaved');
    stageImage($unsaved);
    // Done and saved, a sheet still unreviewed.
    $unreviewed = stageJob('j-unreviewed');
    $image = stageImage($unreviewed, ['review_status' => 'pending']);
    HerbariumSheets::forceCreate(['source_image_id' => $image->image_id, 'scientific_name' => 'Rosa']);
    // Done, saved, reviewed.
    $reviewed = stageJob('j-reviewed');
    $image = stageImage($reviewed, ['review_status' => 'confirmed']);
    HerbariumSheets::forceCreate(['source_image_id' => $image->image_id, 'scientific_name' => 'Rosa']);
    // Done, saved, segmentation never imported (nothing to review).
    $noSegmentation = stageJob('j-no-seg');
    $image = stageImage($noSegmentation);
    HerbariumSheets::forceCreate(['source_image_id' => $image->image_id, 'scientific_name' => 'Rosa']);

    expect(stageOf('j-pending'))->toBe('pending_start')
        ->and(stageOf('j-running'))->toBe('in_progress')
        ->and(stageOf('j-failed'))->toBe('failed')
        ->and(stageOf('j-unsaved'))->toBe('in_review')
        ->and(stageOf('j-unreviewed'))->toBe('in_review')
        ->and(stageOf('j-reviewed'))->toBe('completed')
        ->and(stageOf('j-no-seg'))->toBe('completed');

    // The card lists what is still to do: how many accepted sheets are saved, and how many unreviewed.
    $cards = collect($this->getJson('/api/digitisation/jobs?per_page=50')->json('data'))->keyBy('job_id');
    expect($cards['j-unsaved']['saved_sheets_count'])->toBe(0)
        ->and($cards['j-unreviewed']['saved_sheets_count'])->toBe(1)
        ->and($cards['j-unreviewed']['segmentation_unreviewed_count'])->toBe(1);

    $counts = $this->getJson('/api/digitisation/jobs?per_page=50')->json('counts');
    expect($counts)->toMatchArray([
        'all' => 7,
        'pending_start' => 1,
        'in_progress' => 1,
        'in_review' => 2,
        'completed' => 2,
        'failed' => 1,
    ]);
});

it('lists only the saved sheets of the requested job for the Editing picker', function () {
    $job = stageJob('j-picker');
    $image = stageImage($job);
    $sheet = HerbariumSheets::forceCreate(['source_image_id' => $image->image_id, 'scientific_name' => 'Rosa']);
    $other = stageJob('j-other');
    HerbariumSheets::forceCreate(['source_image_id' => stageImage($other)->image_id, 'scientific_name' => 'Acacia']);

    $ids = collect($this->getJson('/api/editing/jobs/j-picker/sheets')->assertOk()->json())->pluck('sheet_id')->all();

    expect($ids)->toBe([$sheet->sheet_id]);
    $this->getJson('/api/editing/jobs/does-not-exist/sheets')->assertNotFound();
});

it('lists only the saved sheets of In review jobs for the Pending review filter', function () {
    $sheetOf = function (string $id, array $job = [], array $image = []) {
        $img = stageImage(stageJob($id, $job), $image);

        return HerbariumSheets::forceCreate(['source_image_id' => $img->image_id, 'scientific_name' => 'Rosa'])->sheet_id;
    };

    $inReview = $sheetOf('p-review', [], ['review_status' => 'pending']);
    $sheetOf('p-done', [], ['review_status' => 'confirmed']);
    $sheetOf('p-running', ['status' => 'running']);
    // A catalogue sheet with no source job is not pending review.
    $manual = HerbariumSheets::forceCreate(['scientific_name' => 'Acacia']);

    $pending = $this->getJson('/api/editing/pending')->assertOk()->json();

    expect(collect($pending)->pluck('sheet_id')->all())->toBe([$inReview])
        ->and($pending[0]['job_name'])->toBe('p-review')
        ->and(collect($pending)->pluck('sheet_id'))->not->toContain($manual->sheet_id);

    // A junior botanist sees only their own jobs' sheets.
    $junior = User::factory()->create(['role' => 'junior_botanist']);
    $this->actingAs($junior)->getJson('/api/editing/pending')->assertOk()->assertExactJson([]);
});
