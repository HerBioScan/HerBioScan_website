<?php

use App\Models\HerbariumSheetEdit;
use App\Models\HerbariumSheets;
use App\Models\OcrAnnotation;
use App\Models\User;

function putSavedAnnotation(OcrAnnotation $annotation, User $user, string $collectionDate)
{
    return test()->actingAs($user)->put("/api/annotations/{$annotation->annotation_id}", [
        'raw_ocr_text' => 'Collected ' . $collectionDate,
        'edited_details' => ['collection_date' => $collectionDate],
        'status' => 'saved',
    ]);
}

it('stores a year-only collection date as Jan 1 of that year, not today\'s month/day', function () {
    $user = User::factory()->create();
    $sheet = HerbariumSheets::factory()->create();
    $annotation = OcrAnnotation::create([
        'herbarium_sheet_id' => $sheet->sheet_id,
        'raw_ocr_text' => '',
        'annotator_id' => $user->user_id,
    ]);

    putSavedAnnotation($annotation, $user, '1955')->assertOk();

    $sheet->refresh();
    expect($sheet->collection_date->toDateString())->toBe('1955-01-01');
    expect($sheet->collection_date_precision)->toBe('year');
});

it('stores a year-month collection date with day padded to 1, precision month', function () {
    $user = User::factory()->create();
    $sheet = HerbariumSheets::factory()->create();
    $annotation = OcrAnnotation::create([
        'herbarium_sheet_id' => $sheet->sheet_id,
        'raw_ocr_text' => '',
        'annotator_id' => $user->user_id,
    ]);

    putSavedAnnotation($annotation, $user, '1985-06')->assertOk();

    $sheet->refresh();
    expect($sheet->collection_date->toDateString())->toBe('1985-06-01');
    expect($sheet->collection_date_precision)->toBe('month');
});

it('stores a full collection date with precision day', function () {
    $user = User::factory()->create();
    $sheet = HerbariumSheets::factory()->create();
    $annotation = OcrAnnotation::create([
        'herbarium_sheet_id' => $sheet->sheet_id,
        'raw_ocr_text' => '',
        'annotator_id' => $user->user_id,
    ]);

    putSavedAnnotation($annotation, $user, '1985-06-19')->assertOk();

    $sheet->refresh();
    expect($sheet->collection_date->toDateString())->toBe('1985-06-19');
    expect($sheet->collection_date_precision)->toBe('day');
});

it('does not log a change when re-saving a legacy sheet\'s untouched collection date', function () {
    // A sheet written before collection_date_precision existed: the date
    // itself is already full, but the precision column is still null.
    $user = User::factory()->create();
    $sheet = HerbariumSheets::factory()->create([
        'collection_date' => '1985-06-19',
        'collection_date_precision' => null,
    ]);
    $annotation = OcrAnnotation::create([
        'herbarium_sheet_id' => $sheet->sheet_id,
        'raw_ocr_text' => '',
        'annotator_id' => $user->user_id,
    ]);

    // Same date the sheet already has - the annotator never touched it.
    putSavedAnnotation($annotation, $user, '1985-06-19')->assertOk();

    $sheet->refresh();
    // Untouched - no update was ever applied, so the precision column stays
    // null (LabelController's own read side already treats null the same
    // as 'day', so this isn't a loss of information).
    expect($sheet->collection_date_precision)->toBeNull();
    expect(HerbariumSheetEdit::where('sheet_id', $sheet->sheet_id)->exists())->toBeFalse();
});
