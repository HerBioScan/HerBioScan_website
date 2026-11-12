<?php

use App\Models\WfoName;
use App\Models\WfoSynonym;
use App\Models\WfoTaxon;
use App\Services\WfoSpeciesLookupService;

function wfoName(string $id, string $name, string $rank = 'species', ?string $authorship = null): WfoName
{
    [$genus, $epithet] = array_pad(explode(' ', $name), 2, null);

    return WfoName::create([
        'id' => $id, 'scientific_name' => $name, 'authorship' => $authorship,
        'rank' => $rank, 'genus' => $genus, 'specific_epithet' => $epithet,
    ]);
}

beforeEach(function () {
    $this->lookup = new WfoSpeciesLookupService;

    // alatus is accepted; "Dipterocarpus gonopterus" and "Dipterocarpus alatus var. x" are its synonyms.
    wfoName('n-alatus', 'Dipterocarpus alatus', authorship: 'Roxb.');
    wfoName('n-gono', 'Dipterocarpus gonopterus', authorship: 'Turcz.');
    wfoName('n-other', 'Dipterocarpus obtusifolius');
    wfoName('n-unplaced', 'Shorea unplaced');

    WfoTaxon::create(['id' => 't-alatus', 'name_id' => 'n-alatus']);
    WfoTaxon::create(['id' => 't-other', 'name_id' => 'n-other']);
    WfoSynonym::create(['id' => 's-gono', 'taxon_id' => 't-alatus', 'name_id' => 'n-gono']);
});

it('reports an accepted name with its synonyms', function () {
    $result = $this->lookup->check('Dipterocarpus alatus');

    expect($result['found'])->toBeTrue()->and($result['matches'])->toHaveCount(1);
    $match = $result['matches'][0];
    expect($match['status'])->toBe('ACCEPTED')
        ->and($match['taxon_id'])->toBe('t-alatus')
        ->and($match['authorship'])->toBe('Roxb.')
        ->and($match['accepted_name'])->toBeNull()
        ->and($match['synonyms'])->toBe([['scientific_name' => 'Dipterocarpus gonopterus', 'authorship' => 'Turcz.']]);
});

it('reports a synonym with the accepted name it points to', function () {
    $match = $this->lookup->check('Dipterocarpus gonopterus')['matches'][0];

    expect($match['status'])->toBe('SYNONYM')
        ->and($match['taxon_id'])->toBeNull()
        ->and($match['accepted_name'])->toBe([[
            'scientific_name' => 'Dipterocarpus alatus', 'authorship' => 'Roxb.', 'taxon_id' => 't-alatus',
        ]])
        ->and($match['synonyms'])->toBe([]); // itself is excluded from its own sibling list
});

it('lists the other synonyms of the same accepted taxon but not the queried one', function () {
    wfoName('n-third', 'Dipterocarpus third', authorship: 'L.');
    WfoSynonym::create(['id' => 's-third', 'taxon_id' => 't-alatus', 'name_id' => 'n-third']);

    $match = $this->lookup->check('Dipterocarpus gonopterus')['matches'][0];

    expect(collect($match['synonyms'])->pluck('scientific_name')->all())->toBe(['Dipterocarpus third']);
});

it('marks a name that is neither accepted nor a synonym as unplaced', function () {
    $match = $this->lookup->check('Shorea unplaced')['matches'][0];

    expect($match['status'])->toBe('UNPLACED')
        ->and($match['taxon_id'])->toBeNull()
        ->and($match['accepted_name'])->toBeNull()
        ->and($match['synonyms'])->toBe([]);
});

it('returns found=false for an unknown name', function () {
    expect($this->lookup->check('Nonexistus plantus'))->toBe(['query' => 'Nonexistus plantus', 'found' => false, 'matches' => []]);
});

it('collapses whitespace and trims the query before matching', function () {
    $result = $this->lookup->check("  Dipterocarpus \t  alatus \n");

    expect($result['query'])->toBe('Dipterocarpus alatus')->and($result['found'])->toBeTrue();
});

it('falls back to genus + epithet when the full string (e.g. with authorship) has no exact match', function () {
    $result = $this->lookup->check('Dipterocarpus alatus Roxb.');

    expect($result['found'])->toBeTrue()
        ->and($result['matches'][0]['scientific_name'])->toBe('Dipterocarpus alatus');
});

it('does not use the genus + epithet fallback for non-species ranks', function () {
    wfoName('n-var', 'Dipterocarpus varius var. foo', rank: 'variety');
    WfoName::whereKey('n-var')->update(['genus' => 'Dipterocarpus', 'specific_epithet' => 'varius']);

    expect($this->lookup->check('Dipterocarpus varius subsp. bar')['found'])->toBeFalse();
});

it('does not fall back for a single-word query', function () {
    expect($this->lookup->check('Dipterocarpus')['found'])->toBeFalse();
});
