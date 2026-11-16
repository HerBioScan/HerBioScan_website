<?php

use App\Models\IdentificationPrediction;
use App\Models\IdentificationRequest;
use App\Models\PlantSpecies;
use App\Models\SpeciesAttribute;
use App\Models\User;

it('attaches catalog morphological traits to each prediction', function () {
    $user = User::factory()->create(['role' => 'senior_botanist']);

    $plant = PlantSpecies::create(['scientific_name' => 'Shorea robusta Gaertn.']);
    $leaf = SpeciesAttribute::create(['name' => 'leaf blade elliptic', 'category' => 'leaf blade']);
    $habit = SpeciesAttribute::create(['name' => 'habit tree', 'category' => 'habit']);
    $plant->traits()->attach([$leaf->attribute_id, $habit->attribute_id]);

    $request = IdentificationRequest::create([
        'user_id' => $user->user_id,
        'image_path' => 'identification_pipeline/uploads/x.jpg',
        'status' => 'completed',
    ]);

    foreach (['Shorea robusta', 'Unknown species'] as $rank => $species) {
        IdentificationPrediction::create([
            'identification_request_id' => $request->id,
            'species' => $species,
            'confidence' => 50,
            'rank' => $rank + 1,
            'class_index' => $rank,
        ]);
    }

    $this->actingAs($user)
        ->getJson("/api/identification-status/{$request->id}")
        ->assertOk()
        ->assertJsonPath('predictions.0.species', 'Shorea robusta')
        ->assertJsonPath('predictions.0.traits', [
            ['name' => 'habit tree', 'category' => 'habit'],
            ['name' => 'leaf blade elliptic', 'category' => 'leaf blade'],
        ])
        ->assertJsonPath('predictions.1.traits', []);
});
