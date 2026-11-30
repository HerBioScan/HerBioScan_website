<?php

use App\Models\HerbariumSheets;
use App\Models\PlantSpecies;
use App\Models\User;

it('lists sheets without an image after those with one, and shows an external image', function () {
    $this->withoutVite();
    $plant = PlantSpecies::create(['scientific_name' => 'Dipterocarpus oblongifolius']);
    // the imageless sheet is the newest on every date the lists sort by
    $without = HerbariumSheets::create(['plant_id' => $plant->plant_id, 'collection_date' => '2024-01-01', 'latitude' => 2, 'longitude' => 113]);
    $with = HerbariumSheets::create(['plant_id' => $plant->plant_id, 'collection_date' => '1960-01-01', 'sheet_image_path' => 'https://example.test/a.jpg', 'latitude' => 3, 'longitude' => 114]);
    HerbariumSheets::whereKey($with->sheet_id)->update(['created_at' => now()->subYear()]);
    $this->actingAs(User::factory()->create());
    $order = [$with->sheet_id, $without->sheet_id];

    $preview = $this->getJson("/api/species/{$plant->plant_id}/specimens")->json('data');
    expect(array_column($preview, 'sheet_id'))->toBe($order);

    $detail = $this->get("/species/{$plant->plant_id}")->inertiaProps('herbariumSheets');
    expect(array_column($detail, 'sheet_id'))->toBe($order);

    $tab = $this->get('/species?tab=specimens')->inertiaProps('specimens');
    expect(array_column($tab, 'sheet_id'))->toBe($order)
        ->and($tab[0]['thumbnail_url'])->toBe('https://example.test/a.jpg')
        ->and($tab[1]['thumbnail_url'])->toBeNull();

    $pins = collect($this->getJson('/herbarium-sheets')->json())->pluck('image', 'id');
    expect($pins[$with->sheet_id])->toBe('https://example.test/a.jpg')
        ->and($pins[$without->sheet_id])->toBeNull();
});

it('opens the page that holds the highlighted sheet', function () {
    $this->withoutVite();
    // 13 sheets with an image and 1 without, which is the newest but sorts last: page 2 of 12 per page
    foreach (range(1, 13) as $i) {
        HerbariumSheets::create(['sheet_image_path' => "https://example.test/{$i}.jpg"]);
    }
    $without = HerbariumSheets::create([]);
    $this->actingAs(User::factory()->create());

    $page = $this->get("/species?tab=specimens&highlight={$without->sheet_id}");

    expect(array_column($page->inertiaProps('specimens'), 'sheet_id'))->toContain($without->sheet_id);
});
