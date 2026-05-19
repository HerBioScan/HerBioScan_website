<?php

use App\Models\AssociatedSpecies;

uses(Tests\TestCase::class);

describe('AssociatedSpecies model', function () {
    it('has expected fillable fields', function () {
        $model = new AssociatedSpecies();
        expect($model->getFillable())->toBe(['sheet_id', 'plant_id']);
    });

    it('uses associated_species table', function () {
        $model = new AssociatedSpecies();
        expect($model->getTable())->toBe('associated_species');
    });
});
