<?php

use App\Models\HerbariumSheetEdit;
use App\Models\HerbariumSheets;
use App\Models\OcrAnnotation;
use App\Models\PlantSpecies;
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

it('re-links a sheet to a different catalog species when the species picker commits a new plant_id', function () {
    $user = User::factory()->create();
    $speciesA = PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);
    $speciesB = PlantSpecies::create(['scientific_name' => 'Hibiscus rosa-sinensis L.']);
    $sheet = HerbariumSheets::factory()->create([
        'plant_id' => $speciesA->plant_id,
        'scientific_name' => $speciesA->scientific_name,
    ]);
    $annotation = OcrAnnotation::create([
        'herbarium_sheet_id' => $sheet->sheet_id,
        'raw_ocr_text' => '',
        'annotator_id' => $user->user_id,
    ]);

    // Same shape SpeciesPicker.tsx sends: the picked name alongside its id.
    test()->actingAs($user)->put("/api/annotations/{$annotation->annotation_id}", [
        'raw_ocr_text' => 'Re-identified',
        'edited_details' => [
            'species' => $speciesB->scientific_name,
            'species_plant_id' => (string) $speciesB->plant_id,
        ],
        'status' => 'saved',
    ])->assertOk();

    $sheet->refresh();
    expect($sheet->plant_id)->toBe($speciesB->plant_id);
    expect($sheet->scientific_name)->toBe($speciesB->scientific_name);

    // Logged under scientific_name, the labelled column - not a raw,
    // unlabelled plant_id entry.
    $edit = HerbariumSheetEdit::where('sheet_id', $sheet->sheet_id)->first();
    expect($edit)->not->toBeNull();
    expect($edit->changes)->toHaveKey('scientific_name');
    expect($edit->changes)->not->toHaveKey('plant_id');
    expect($edit->changes['scientific_name'])->toEqual([
        'old' => $speciesA->scientific_name,
        'new' => $speciesB->scientific_name,
    ]);
});

it('ignores an unknown species_plant_id and falls back to the plain text', function () {
    $user = User::factory()->create();
    $sheet = HerbariumSheets::factory()->create(['scientific_name' => 'Old Name']);
    $annotation = OcrAnnotation::create([
        'herbarium_sheet_id' => $sheet->sheet_id,
        'raw_ocr_text' => '',
        'annotator_id' => $user->user_id,
    ]);

    test()->actingAs($user)->put("/api/annotations/{$annotation->annotation_id}", [
        'raw_ocr_text' => 'Edited',
        'edited_details' => [
            'species' => 'Typed Name',
            'species_plant_id' => '999999',
        ],
        'status' => 'saved',
    ])->assertOk();

    $sheet->refresh();
    expect($sheet->scientific_name)->toBe('Typed Name');
    expect($sheet->plant_id)->toBeNull();
});
