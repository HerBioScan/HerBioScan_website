<?php

use App\Models\HerbariumSheets;
use App\Models\PlantSpecies;
use App\Models\User;
use Inertia\Testing\AssertableInertia as Assert;

// The plant detail page's Edit button opens the picker on the sheet's species with the sheet selected.
it('opens the picker with the sheet preselected instead of the editor', function () {
    $user = User::factory()->create(['role' => 'senior_botanist']);
    $plant = PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);
    $sheet = HerbariumSheets::create(['scientific_name' => 'Rosa chinensis Jacq.', 'plant_id' => $plant->plant_id]);
    HerbariumSheets::create(['scientific_name' => 'Rosa chinensis Jacq.', 'plant_id' => $plant->plant_id]);

    $this->actingAs($user)->get("/manual-annotation?select_sheet={$sheet->sheet_id}")->assertOk()->assertInertia(fn (Assert $page) => $page
        ->where('openAnnotation', null)
        ->where('preselect.sheet_id', $sheet->sheet_id)
        ->where('preselect.plant_id', $plant->plant_id)
        ->where('preselect.scientific_name', 'Rosa chinensis Jacq.')
        ->where('preselect.sheets_count', 2));
});

it('ignores an unknown sheet', function () {
    $user = User::factory()->create(['role' => 'senior_botanist']);

    $this->actingAs($user)->get('/manual-annotation?select_sheet=999999')->assertOk()->assertInertia(fn (Assert $page) => $page
        ->where('preselect', null));
});
