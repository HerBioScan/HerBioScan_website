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

it('returns more than a screenful of recent sheets, up to the limit, so the picker has pages to scroll', function () {
    $user = User::factory()->create(['role' => 'junior_botanist']);

    foreach (range(1, 25) as $i) {
        $sheet = HerbariumSheets::create(['scientific_name' => "Sheet {$i}"]);
        HerbariumSheets::whereKey($sheet->sheet_id)->update(['created_at' => now()->subMinutes(30 - $i), 'last_annotated_at' => now()->subMinutes(30 - $i), 'last_annotated_by' => $user->user_id]);
    }

    $response = $this->actingAs($user)->getJson('/api/editing/recent')->assertOk();

    expect($response->json('added'))->toHaveCount(20)
        ->and($response->json('edited'))->toHaveCount(20)
        ->and($response->json('added.0.scientific_name'))->toBe('Sheet 25');
});

it('lists every species that has a sheet, not just the first twenty', function () {
    $user = User::factory()->create(['role' => 'junior_botanist']);

    foreach (range(1, 30) as $i) {
        $plant = \App\Models\PlantSpecies::create(['scientific_name' => sprintf('Genus species%02d', $i)]);
        HerbariumSheets::create(['scientific_name' => $plant->scientific_name, 'plant_id' => $plant->plant_id]);
    }

    $this->actingAs($user)->getJson('/api/editing/species')->assertOk()->assertJsonCount(30);
});
