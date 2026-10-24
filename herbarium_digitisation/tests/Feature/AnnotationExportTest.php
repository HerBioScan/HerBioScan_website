<?php

use App\Models\AnnotationBatch;
use App\Models\OcrAnnotation;
use App\Models\User;

it('nests every annotation folder under one export session folder and adds raw_ocr_cleaned.txt', function () {
    $user = User::factory()->create();

    OcrAnnotation::create([
        'source_filename' => '3961887302/c4625fad',
        'raw_ocr_text' => 'Family: Dipterocarpaceae',
        'edited_details' => ['family' => 'Dipterocarpaceae'],
        'annotator_id' => $user->user_id,
    ]);

    $second = OcrAnnotation::create([
        'raw_ocr_text' => 'Locality: Bukit Tiban',
        'edited_details' => ['locality' => 'Bukit Tiban'],
        'annotator_id' => $user->user_id,
    ]);

    $response = $this->actingAs($user)->get('/api/annotations/export');

    $response->assertOk();

    $zipPath = $response->getFile()->getPathname();
    $zip = new ZipArchive();
    $zip->open($zipPath);

    // Every entry lives under a single "annotations-export-<timestamp>/" folder.
    $firstEntryName = $zip->getNameIndex(0);
    expect($firstEntryName)->toMatch('#^annotations-export-\d{8}-\d{6}/#');
    $sessionFolder = explode('/', $firstEntryName)[0];

    $firstFolder = "{$sessionFolder}/3961887302/c4625fad";
    $secondFolder = "{$sessionFolder}/annotation-{$second->annotation_id}";

    expect($zip->getFromName("{$firstFolder}/raw_ocr.txt"))->toBe('Family: Dipterocarpaceae');
    expect($zip->getFromName("{$firstFolder}/raw_ocr_cleaned.txt"))->toBe('Family: Dipterocarpaceae');
    expect($zip->locateName("{$firstFolder}/labels.json"))->not->toBeFalse();

    expect($zip->getFromName("{$secondFolder}/raw_ocr.txt"))->toBe('Locality: Bukit Tiban');
    expect($zip->getFromName("{$secondFolder}/raw_ocr_cleaned.txt"))->toBe('Locality: Bukit Tiban');

    $labels = json_decode($zip->getFromName("{$firstFolder}/labels.json"), true);
    expect($labels['edited_details'])->toBe(['family' => 'Dipterocarpaceae']);
    expect($labels['field_validation']['family'])->toBe(['suggestion' => 'Dipterocarpaceae', 'app_annotated' => true]);
    expect($labels['field_validation']['species'])->toBe(['suggestion' => '', 'app_annotated' => false]);

    $zip->close();
});

it('scopes a batch export to that batch only, with a labels.json per image folder', function () {
    $user = User::factory()->create();
    $batch = AnnotationBatch::create(['name' => 'Kepong run', 'total_entries' => 1, 'owner_id' => $user->user_id]);

    $inBatch = OcrAnnotation::create([
        'batch_id' => $batch->batch_id, 'status' => 'saved', 'source_filename' => 'a/1',
        'raw_ocr_text' => 'Family: Dipterocarpaceae',
        'edited_details' => ['family' => 'Dipterocarpaceae'],
        'annotator_id' => $user->user_id,
    ]);

    // Standalone (no batch_id) - must NOT show up in the batch's export.
    $standalone = OcrAnnotation::create([
        'status' => 'saved', 'raw_ocr_text' => 'Locality: Bukit Tiban',
        'edited_details' => ['locality' => 'Bukit Tiban'],
        'annotator_id' => $user->user_id,
    ]);

    $response = $this->actingAs($user)->get("/api/annotation-batches/{$batch->batch_id}/export");

    $response->assertOk();

    $zip = new ZipArchive();
    $zip->open($response->getFile()->getPathname());

    $firstEntryName = $zip->getNameIndex(0);
    expect($firstEntryName)->toMatch('#^batch-' . $batch->batch_id . '-Kepong_run/#');
    $sessionFolder = explode('/', $firstEntryName)[0];
    $folder = "{$sessionFolder}/a/1";

    expect($zip->numFiles)->toBe(3); // raw_ocr.txt + raw_ocr_cleaned.txt + labels.json, no images attached
    expect($zip->locateName("{$folder}/labels.json"))->not->toBeFalse();
    expect($zip->locateName("{$sessionFolder}/annotation-{$standalone->annotation_id}/labels.json"))->toBeFalse();

    $labels = json_decode($zip->getFromName("{$folder}/labels.json"), true);
    expect($labels['metadata']['id'])->toBe($inBatch->annotation_id);
    expect($labels['edited_details'])->toBe(['family' => 'Dipterocarpaceae']);

    $zip->close();
});

it('blocks downloading another user\'s batch export', function () {
    $owner = User::factory()->create();
    $other = User::factory()->create();
    $batch = AnnotationBatch::create(['name' => 'b', 'total_entries' => 1, 'owner_id' => $owner->user_id]);

    $this->actingAs($other)->get("/api/annotation-batches/{$batch->batch_id}/export")->assertForbidden();
});
