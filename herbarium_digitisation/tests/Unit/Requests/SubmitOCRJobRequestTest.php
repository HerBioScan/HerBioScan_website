<?php

use App\Http\Requests\SubmitOCRJobRequest;

uses(Tests\TestCase::class);

describe('SubmitOCRJobRequest', function () {
    it('authorize returns true', function () {
        $request = new SubmitOCRJobRequest();
        expect($request->authorize())->toBeTrue();
    });

    it('rules require run_name as string max 128', function () {
        $request = new SubmitOCRJobRequest();
        $rules   = $request->rules();

        expect($rules)->toHaveKey('run_name');
        expect($rules['run_name'])->toContain('required');
        expect($rules['run_name'])->toContain('string');
        expect(in_array('max:128', $rules['run_name']))->toBeTrue();
    });

    it('rules require files as array min 1', function () {
        $request = new SubmitOCRJobRequest();
        $rules   = $request->rules();

        expect($rules)->toHaveKey('files');
        expect($rules['files'])->toContain('required');
        expect($rules['files'])->toContain('array');
        expect(in_array('min:1', $rules['files']))->toBeTrue();
    });

    it('rules validate each file as image mimes', function () {
        $request = new SubmitOCRJobRequest();
        $rules   = $request->rules();

        expect($rules)->toHaveKey('files.*');
        expect($rules['files.*'])->toContain('file');
        $hasMimes = collect($rules['files.*'])->contains(fn($r) => is_string($r) && str_starts_with($r, 'mimes:'));
        expect($hasMimes)->toBeTrue();
    });
});
