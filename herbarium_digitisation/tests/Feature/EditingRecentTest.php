<?php

use App\Models\HerbariumSheets;
use App\Models\User;

it('lists the newest sheets as recently added and only saved-through-editor sheets as recently edited', function () {
    $user = User::factory()->create(['role' => 'junior_botanist']);

    $old = HerbariumSheets::create(['scientific_name' => 'Old sheet']);
    $new = HerbariumSheets::create(['scientific_name' => 'New sheet']);
    HerbariumSheets::whereKey($old->sheet_id)->update(['created_at' => now()->subDays(5), 'last_annotated_at' => now()->subDay(), 'last_annotated_by' => $user->user_id]);

    $response = $this->actingAs($user)->getJson('/api/editing/recent')->assertOk();

    expect($response->json('added.0.sheet_id'))->toBe($new->sheet_id)
        ->and($response->json('added'))->toHaveCount(2)
        ->and($response->json('edited'))->toHaveCount(1)
        ->and($response->json('edited.0.sheet_id'))->toBe($old->sheet_id)
        ->and($response->json('edited.0.last_annotated_by_name'))->toBe($user->name);
});

it('keeps the recent lists to the botanist roles', function () {
    $this->actingAs(User::factory()->create(['role' => 'admin']))->getJson('/api/editing/recent')->assertForbidden();
});
