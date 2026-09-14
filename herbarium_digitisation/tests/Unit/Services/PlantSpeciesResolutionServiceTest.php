<?php

use App\Models\PlantSpecies;
use App\Models\WfoName;
use App\Models\WfoSynonym;
use App\Models\WfoTaxon;
use App\Services\PlantSpeciesResolutionService;
use App\Services\SpeciesResolution;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;

uses(Tests\TestCase::class, RefreshDatabase::class);

function resolver(): PlantSpeciesResolutionService
{
    return app(PlantSpeciesResolutionService::class);
}

/**
 * Seeds a WFO accepted name + taxon, plus a synonym name pointing at that
 * taxon, so `$synonymName` resolves as a SYNONYM of `$acceptedName`.
 */
function seedWfoSynonym(string $acceptedName, string $synonymName): void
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

it('returns null when WFO does not recognize the name at all', function () {
    $resolution = resolver()->resolveForConfirmation('Totally Madeupus Nonexistus', null);

    expect($resolution)->toBeNull();
});

it('creates a new species when WFO recognizes the name but it is not a synonym of anything local', function () {
    WfoName::create([
        'id' => 'wfo-unplaced-1',
        'scientific_name' => 'Ficus unplacedis',
        'authorship' => 'Benth.',
        'rank' => 'species',
        'genus' => 'Ficus',
        'specific_epithet' => 'unplacedis',
    ]);

    $resolution = resolver()->resolveForConfirmation('Ficus unplacedis', null);

    expect($resolution)->not->toBeNull();
    expect($resolution->note)->toBe(SpeciesResolution::NEW_SPECIES);
    expect($resolution->species->scientific_name)->toBe('Ficus unplacedis Benth.');
    expect(PlantSpecies::where('scientific_name', 'Ficus unplacedis Benth.')->exists())->toBeTrue();
});

it('returns an existing_match when the submitted name is already a catalog entry', function () {
    $existing = PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);

    $resolution = resolver()->resolveForConfirmation('Rosa chinensis', null);

    expect($resolution->note)->toBe(SpeciesResolution::EXISTING_MATCH);
    expect($resolution->species->plant_id)->toBe($existing->plant_id);
});

it('flags synonym_of_prediction when the synonym resolves to the top-1 predicted species', function () {
    seedWfoSynonym('Rosa chinensis', 'Rosa indica');
    $accepted = PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);

    $resolution = resolver()->resolveForConfirmation('Rosa indica', 'Rosa chinensis');

    expect($resolution->note)->toBe(SpeciesResolution::SYNONYM_OF_PREDICTION);
    expect($resolution->species->plant_id)->toBe($accepted->plant_id);
});

it('flags synonym_of_other when the synonym resolves to a species other than the prediction', function () {
    seedWfoSynonym('Rosa chinensis', 'Rosa indica');
    $accepted = PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);

    $resolution = resolver()->resolveForConfirmation('Rosa indica', 'Ficus benjamina');

    expect($resolution->note)->toBe(SpeciesResolution::SYNONYM_OF_OTHER);
    expect($resolution->species->plant_id)->toBe($accepted->plant_id);
});

it('flags synonym_of_other when no predicted species is given at all', function () {
    seedWfoSynonym('Rosa chinensis', 'Rosa indica');
    $accepted = PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);

    $resolution = resolver()->resolveForConfirmation('Rosa indica', null);

    expect($resolution->note)->toBe(SpeciesResolution::SYNONYM_OF_OTHER);
    expect($resolution->species->plant_id)->toBe($accepted->plant_id);
});

it('resolveOrCreate (no prediction) still resolves the synonym to the existing catalog species', function () {
    seedWfoSynonym('Rosa chinensis', 'Rosa indica');
    $accepted = PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);

    $species = resolver()->resolveOrCreate('Rosa indica');

    expect($species)->not->toBeNull();
    expect($species->plant_id)->toBe($accepted->plant_id);
});
