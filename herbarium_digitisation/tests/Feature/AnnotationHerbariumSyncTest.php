<?php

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
