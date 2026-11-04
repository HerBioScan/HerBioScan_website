<?php

use App\Models\IdentificationRequest;
use App\Models\PlantSpecies;
use App\Models\User;
use App\Models\WfoName;
use App\Models\WfoSynonym;
use App\Models\WfoTaxon;
use Illuminate\Support\Str;

function seedWfoSynonymPair(string $acceptedName, string $synonymName): void
{
    $acceptedWfoName = WfoName::create([
        'id' => 'wfo-accepted-' . Str::slug($acceptedName),
        'scientific_name' => $acceptedName,
        'authorship' => 'L.',
        'rank' => 'species',
        'genus' => explode(' ', $acceptedName)[0],
        'specific_epithet' => explode(' ', $acceptedName)[1],
    ]);

    $taxon = WfoTaxon::create([
        'id' => 'wfo-taxon-' . Str::slug($acceptedName),
        'name_id' => $acceptedWfoName->id,
    ]);

    $synonymWfoName = WfoName::create([
        'id' => 'wfo-synonym-' . Str::slug($synonymName),
        'scientific_name' => $synonymName,
        'authorship' => 'Mill.',
        'rank' => 'species',
        'genus' => explode(' ', $synonymName)[0],
        'specific_epithet' => explode(' ', $synonymName)[1],
    ]);

    WfoSynonym::create([
        'id' => 'wfo-synrec-' . Str::slug($synonymName),
        'taxon_id' => $taxon->id,
        'name_id' => $synonymWfoName->id,
    ]);
}

function makeIdentificationRequest(int $userId, ?string $predictedSpecies = null): IdentificationRequest
{
    return IdentificationRequest::create([
        'user_id' => $userId,
        'image_path' => 'identification_pipeline/uploads/test.jpg',
        'status' => 'completed',
        'predicted_species' => $predictedSpecies,
        'confidence' => 0.9,
    ]);
}

it('creates a new species when the corrected name is unrecognized by the catalog but known to WFO', function () {
    $user = User::factory()->create();

    WfoName::create([
        'id' => 'wfo-unplaced-1',
        'scientific_name' => 'Ficus unplacedis',
        'authorship' => 'Benth.',
        'rank' => 'species',
        'genus' => 'Ficus',
        'specific_epithet' => 'unplacedis',
    ]);

    $job = makeIdentificationRequest($user->user_id, 'Something else entirely');

    $response = $this->actingAs($user)->postJson('/api/confirm-identification', [
        'request_id' => $job->id,
        'corrected_species' => 'Ficus unplacedis',
    ]);

    $response->assertOk();
    $response->assertJson(['success' => true, 'note' => 'new_species']);

    $job->refresh();
    expect($job->is_corrected)->toBeTrue();
    expect($job->status)->toBe('corrected');
    expect($job->corrected_species)->toBe('Ficus unplacedis Benth.');
    expect($job->correction_note)->toBe('new_species');
    expect($job->corrected_by)->toBe($user->user_id);
});

it('tells the user it is a synonym of the predicted species and saves under the accepted name', function () {
    $user = User::factory()->create();

    seedWfoSynonymPair('Rosa chinensis', 'Rosa indica');
    PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);

    $job = makeIdentificationRequest($user->user_id, 'Rosa chinensis');

    $response = $this->actingAs($user)->postJson('/api/confirm-identification', [
        'request_id' => $job->id,
        'corrected_species' => 'Rosa indica',
    ]);

    $response->assertOk();
    $response->assertJson([
        'success' => true,
        'note' => 'synonym_of_prediction',
        'species' => 'Rosa chinensis Jacq.',
    ]);
    expect($response->json('message'))->toContain('synonym');

    $job->refresh();
    expect($job->corrected_species)->toBe('Rosa chinensis Jacq.');
    expect($job->correction_note)->toBe('synonym_of_prediction');
});

it('tells the user the accepted name when the synonym resolves to a different catalog species', function () {
    $user = User::factory()->create();

    seedWfoSynonymPair('Rosa chinensis', 'Rosa indica');
    PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);

    $job = makeIdentificationRequest($user->user_id, 'Ficus benjamina');

    $response = $this->actingAs($user)->postJson('/api/confirm-identification', [
        'request_id' => $job->id,
        'corrected_species' => 'Rosa indica',
    ]);

    $response->assertOk();
    $response->assertJson([
        'success' => true,
        'note' => 'synonym_of_other',
        'species' => 'Rosa chinensis Jacq.',
    ]);

    $job->refresh();
    expect($job->corrected_species)->toBe('Rosa chinensis Jacq.');
    expect($job->correction_note)->toBe('synonym_of_other');
});

it('returns 422 and leaves the request untouched when the species name is unrecognized', function () {
    $user = User::factory()->create();
    $job = makeIdentificationRequest($user->user_id, 'Rosa chinensis');

    $response = $this->actingAs($user)->postJson('/api/confirm-identification', [
        'request_id' => $job->id,
        'corrected_species' => 'Totally Madeupus Nonexistus',
    ]);

    $response->assertStatus(422);
    $response->assertJson(['success' => false]);

    $job->refresh();
    expect($job->is_corrected)->toBeFalse();
    expect($job->corrected_species)->toBeNull();
});

it('lets a junior botanist confirm once but not change a confirmed species', function () {
    $junior = User::factory()->create(['role' => 'junior_botanist']);
    PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);
    $job = makeIdentificationRequest($junior->user_id, 'Rosa chinensis');

    $this->actingAs($junior)->postJson('/api/confirm-identification', [
        'request_id' => $job->id,
        'corrected_species' => 'Rosa chinensis',
    ])->assertOk();

    $this->actingAs($junior)->postJson('/api/confirm-identification', [
        'request_id' => $job->id,
        'corrected_species' => 'Rosa chinensis',
    ])->assertForbidden()->assertJson(['success' => false]);
});

it('lets a senior botanist change an already confirmed species', function () {
    $senior = User::factory()->create(['role' => 'senior_botanist']);
    PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);
    $job = makeIdentificationRequest($senior->user_id, 'Rosa chinensis');

    foreach (range(1, 2) as $_) {
        $this->actingAs($senior)->postJson('/api/confirm-identification', [
            'request_id' => $job->id,
            'corrected_species' => 'Rosa chinensis',
        ])->assertOk();
    }

    expect(\App\Models\AuditLog::pluck('action')->all())->toBe(['species.confirmed', 'species.overridden']);
});

it('returns 404 when the identification request belongs to another user', function () {
    $owner = User::factory()->create();
    $other = User::factory()->create();
    $job = makeIdentificationRequest($owner->user_id, 'Rosa chinensis');

    $response = $this->actingAs($other)->postJson('/api/confirm-identification', [
        'request_id' => $job->id,
        'corrected_species' => 'Rosa chinensis',
    ]);

    $response->assertStatus(404);
});
