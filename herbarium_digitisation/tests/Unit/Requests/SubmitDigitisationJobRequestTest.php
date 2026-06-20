<?php

use App\Http\Requests\SubmitDigitisationJobRequest;

uses(Tests\TestCase::class);

describe('SubmitDigitisationJobRequest', function () {
    it('authorize returns true', function () {
        $request = new SubmitDigitisationJobRequest();
        expect($request->authorize())->toBeTrue();
    });

    it('rules require run_name as string max 128', function () {
        $request = new SubmitDigitisationJobRequest();
        $rules   = $request->rules();

        expect($rules)->toHaveKey('run_name');
        expect($rules['run_name'])->toContain('required');
        expect($rules['run_name'])->toContain('string');
        expect(in_array('max:128', $rules['run_name']))->toBeTrue();
    });

    it('rules require files as array with min:1', function () {
        $request = new SubmitDigitisationJobRequest();
        $rules   = $request->rules();

        expect($rules)->toHaveKey('files');
        expect($rules['files'])->toContain('required');
        expect($rules['files'])->toContain('array');
        expect(in_array('min:1', $rules['files']))->toBeTrue();
    });

    it('sanitizedConfigOverrides returns empty array for non-admin user', function () {
        $request = new SubmitDigitisationJobRequest();

        // No authenticated user => is_admin is null/false
        $overrides = $request->sanitizedConfigOverrides();
        expect($overrides)->toBe([]);
    });
});
