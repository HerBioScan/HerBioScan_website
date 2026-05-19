<?php

use App\Models\DigitisationJob;
use App\Models\DigitisationResult;

uses(Tests\TestCase::class);

describe('DigitisationResult model', function () {
    it('has expected fillable fields', function () {
        $result = new DigitisationResult();
        expect($result->getFillable())->toBe([
            'digitisation_job_id',
            'record_index',
            'data',
        ]);
    });

    it('casts data as array', function () {
        $result = new DigitisationResult();
        expect($result->getCasts())->toHaveKey('data', 'array');
    });

    it('job relationship returns BelongsTo', function () {
        $result = new DigitisationResult();
        $relation = $result->job();
        expect($relation)->toBeInstanceOf(\Illuminate\Database\Eloquent\Relations\BelongsTo::class);
    });
});
