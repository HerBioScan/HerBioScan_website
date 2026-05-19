<?php

use App\Concerns\ProfileValidationRules;

uses(Tests\TestCase::class);

$subject = new class {
    use ProfileValidationRules;

    public function getRules(?int $userId = null): array
    {
        return $this->profileRules($userId);
    }
};

describe('ProfileValidationRules trait', function () use ($subject) {
    it('profileRules returns name and email keys', function () use ($subject) {
        $rules = $subject->getRules();
        expect($rules)->toHaveKeys(['name', 'email']);
    });

    it('name rules contain required and max:255', function () use ($subject) {
        $rules = $subject->getRules();
        expect($rules['name'])->toContain('required');
        expect(in_array('max:255', $rules['name']))->toBeTrue();
    });

    it('email rules contain required and email', function () use ($subject) {
        $rules = $subject->getRules();
        expect($rules['email'])->toContain('required');
        expect($rules['email'])->toContain('email');
    });

    it('email rules include unique rule when no userId given', function () use ($subject) {
        $rules = $subject->getRules(null);
        $emailRules = $rules['email'];
        $hasUnique = collect($emailRules)->contains(fn($r) => is_string($r) && str_contains($r, 'unique')
            || (is_object($r) && method_exists($r, '__toString') && str_contains((string)$r, 'unique'))
            || (is_object($r) && $r instanceof \Illuminate\Validation\Rules\Unique)
        );
        expect($hasUnique)->toBeTrue();
    });
});
