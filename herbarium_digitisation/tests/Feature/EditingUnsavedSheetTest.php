<?php

use App\Models\ExtractJob;
use App\Models\ExtractJobImage;
use App\Models\HerbariumSheets;
use App\Models\OcrAnnotation;
use App\Models\User;
use Inertia\Testing\AssertableInertia as Assert;

// The Editing editor opens on an accepted image whose metadata is not saved yet; saving creates the sheet.
function unsavedImage(?User $owner = null, array $details = ['collector' => 'Smith', 'locality' => 'Kabili']): ExtractJobImage
{
    $job = ExtractJob::create([
        'external_job_id' => 'u-'.uniqid(),
        'job_name' => 'Unsaved job',
        'status' => 'completed',
        'iqc_status' => 'completed',
        'ocr_status' => 'completed',
        'user_id' => $owner?->user_id,
    ]);
    $image = $job->images()->create([
        'original_filename' => 'sheet.png',
        'stored_path' => "{$job->external_job_id}/sheet.png",
        'iqc_status' => 'completed',
        'iqc_decision' => 'accept',
        'accepted_for_submission' => true,
    ]);
    $image->forceFill([
        'ocr_text' => 'Raw label text',
        'thumbnail_path' => "{$job->external_job_id}/thumb.png",
        'ocr_llm_verified' => ['edited_details' => $details],
    ])->save();

    return $image;
}

beforeEach(function () {
    $this->senior = User::factory()->create(['role' => 'senior_botanist']);
    $this->actingAs($this->senior);
});

it('opens an unsaved image as a draft prefilled from its OCR results, and reuses it', function () {
    $image = unsavedImage();

    $this->get("/manual-annotation?image_id={$image->image_id}")->assertOk()->assertInertia(fn (Assert $page) => $page
        ->where('openAnnotation.sourceImageId', $image->image_id)
        ->where('openAnnotation.herbariumSheetId', null)
        ->where('openAnnotation.rawOcrText', 'Raw label text')
        ->where('openAnnotation.editedDetails.collector', 'Smith'));

    $this->get("/manual-annotation?image_id={$image->image_id}")->assertOk();

    expect(OcrAnnotation::where('source_image_id', $image->image_id)->count())->toBe(1)
        // Opening never touches the catalogue.
        ->and(HerbariumSheets::where('source_image_id', $image->image_id)->exists())->toBeFalse();
});

it('creates the catalogue sheet when the draft is saved', function () {
    $image = unsavedImage();
    $this->get("/manual-annotation?image_id={$image->image_id}")->assertOk();
    $annotation = OcrAnnotation::where('source_image_id', $image->image_id)->firstOrFail();

    $response = $this->putJson("/api/annotations/{$annotation->annotation_id}", [
        'raw_ocr_text' => 'Raw label text',
        'edited_details' => ['collector' => 'Jones', 'locality' => 'Kabili F.R.'],
        'status' => 'saved',
    ])->assertOk();

    $sheet = HerbariumSheets::where('source_image_id', $image->image_id)->firstOrFail();
    expect($response->json('herbarium_sheet_id'))->toBe($sheet->sheet_id)
        ->and($sheet->collector_name)->toBe('Jones')
        ->and($sheet->last_annotated_by)->toBe($this->senior->user_id)
        // The draft was only a staging area, and the job details page now shows the saved values.
        ->and(OcrAnnotation::where('source_image_id', $image->image_id)->exists())->toBeFalse()
        ->and($image->fresh()->ocr_llm_verified['edited_details']['collector'])->toBe('Jones');
});

it('keeps a draft save from creating the sheet', function () {
    $image = unsavedImage();
    $this->get("/manual-annotation?image_id={$image->image_id}")->assertOk();
    $annotation = OcrAnnotation::where('source_image_id', $image->image_id)->firstOrFail();

    $this->putJson("/api/annotations/{$annotation->annotation_id}", [
        'raw_ocr_text' => 'Raw label text',
        'edited_details' => ['collector' => 'Jones'],
    ])->assertOk()->assertJsonPath('herbarium_sheet_id', null);

    expect(HerbariumSheets::where('source_image_id', $image->image_id)->exists())->toBeFalse();
});

it('opens the saved sheet when the image was saved in the meantime', function () {
    $image = unsavedImage();
    $sheet = HerbariumSheets::forceCreate(['source_image_id' => $image->image_id, 'scientific_name' => 'Rosa']);

    $this->get("/manual-annotation?image_id={$image->image_id}")->assertOk()->assertInertia(fn (Assert $page) => $page
        ->where('openAnnotation.herbariumSheetId', $sheet->sheet_id));
});

it('does not open another user\'s job image for a junior botanist', function () {
    $image = unsavedImage($this->senior);
    $junior = User::factory()->create(['role' => 'junior_botanist']);

    $this->actingAs($junior)->get("/manual-annotation?image_id={$image->image_id}")->assertNotFound();
});

it('tells the picker the name and stage of the job it was opened for', function () {
    $image = unsavedImage();
    $job = $image->job;

    // Nothing saved yet, so the job is In review.
    $this->get("/manual-annotation?job_id={$job->external_job_id}")->assertInertia(fn (Assert $page) => $page
        ->where('jobName', 'Unsaved job')
        ->where('jobStage', 'in_review'));

    $this->get('/manual-annotation')->assertInertia(fn (Assert $page) => $page
        ->where('jobName', null)
        ->where('jobStage', null));
});
