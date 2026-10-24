<?php

use App\Models\AnnotationBatch;
use App\Models\OcrAnnotation;
use App\Models\User;

it('creates a batch first, then uploads entries as drafts keyed by folder path', function () {
    $user = User::factory()->create();

    $batchId = $this->actingAs($user)
        ->postJson('/api/annotation-batches', ['name' => 'Kepong run', 'total_entries' => 2])
        ->assertOk()
        ->json('id');

    $url = "/api/annotation-batches/{$batchId}/entries";
    $this->actingAs($user)->post($url, ['source_filename' => 'a/1', 'raw_ocr_text' => 'first'], ['Accept' => 'application/json'])->assertOk();
    $this->actingAs($user)->post($url, ['source_filename' => 'a/1', 'raw_ocr_text' => 'first again'], ['Accept' => 'application/json'])->assertOk();

    $rows = OcrAnnotation::where('batch_id', $batchId)->get();
    expect($rows)->toHaveCount(1);
    expect($rows[0]->status)->toBe('draft');
    expect($rows[0]->raw_ocr_text)->toBe('first again');

    $summary = AnnotationBatch::summariesFor($user->user_id)[0];
    expect($summary['total'])->toBe(2)->and($summary['uploaded'])->toBe(1)->and($summary['saved'])->toBe(0);
});

it('keeps drafts out of the list and export until marked saved', function () {
    $user = User::factory()->create();
    $batch = AnnotationBatch::create(['name' => 'b', 'total_entries' => 1, 'owner_id' => $user->user_id]);
    $draft = OcrAnnotation::create([
        'batch_id' => $batch->batch_id, 'status' => 'draft', 'source_filename' => 'x/1',
        'raw_ocr_text' => 'text', 'annotator_id' => $user->user_id,
    ]);

    $this->actingAs($user)->get('/manual-annotation')->assertInertia(fn ($page) => $page->has('annotations', 0)->has('batches', 1));

    $this->actingAs($user)->putJson("/api/annotations/{$draft->annotation_id}", [
        'raw_ocr_text' => 'text', 'edited_details' => ['family' => 'F'], 'status' => 'saved',
    ])->assertOk();

    $this->actingAs($user)->get('/manual-annotation')->assertInertia(fn ($page) => $page->has('annotations', 1));
});

it('blocks other users from a batch and its entries', function () {
    $owner = User::factory()->create();
    $other = User::factory()->create();
    $batch = AnnotationBatch::create(['name' => 'b', 'total_entries' => 1, 'owner_id' => $owner->user_id]);
    $entry = OcrAnnotation::create([
        'batch_id' => $batch->batch_id, 'status' => 'draft', 'source_filename' => 'x/1',
        'raw_ocr_text' => 'text', 'annotator_id' => $owner->user_id,
    ]);

    $this->actingAs($other)->getJson("/api/annotation-batches/{$batch->batch_id}")->assertForbidden();
    $this->actingAs($other)->postJson("/api/annotation-batches/{$batch->batch_id}/entries", ['source_filename' => 'y'])->assertForbidden();
    $this->actingAs($other)->getJson("/api/annotations/{$entry->annotation_id}")->assertForbidden();
    $this->actingAs($other)->putJson("/api/annotations/{$entry->annotation_id}", ['raw_ocr_text' => 'x', 'edited_details' => ['a' => 'b']])->assertForbidden();
    $this->actingAs($other)->deleteJson("/api/annotation-batches/{$batch->batch_id}")->assertForbidden();
});

it('prefills edited_details on first upload only', function () {
    $user = User::factory()->create();
    $batch = AnnotationBatch::create(['name' => 'b', 'total_entries' => 1, 'owner_id' => $user->user_id]);
    $url = "/api/annotation-batches/{$batch->batch_id}/entries";

    $this->actingAs($user)->post($url, [
        'source_filename' => 'a/1', 'raw_ocr_text' => 't',
        'edited_details' => ['family' => 'Dipterocarpaceae', 'species' => ''],
    ], ['Accept' => 'application/json'])->assertOk();

    $row = OcrAnnotation::where('batch_id', $batch->batch_id)->first();
    expect($row->edited_details)->toBe(['family' => 'Dipterocarpaceae']);

    $row->update(['edited_details' => ['family' => 'Edited by human']]);
    $this->actingAs($user)->post($url, [
        'source_filename' => 'a/1', 'raw_ocr_text' => 't',
        'edited_details' => ['family' => 'Dipterocarpaceae'],
    ], ['Accept' => 'application/json'])->assertOk();

    expect($row->fresh()->edited_details)->toBe(['family' => 'Edited by human']);
});
