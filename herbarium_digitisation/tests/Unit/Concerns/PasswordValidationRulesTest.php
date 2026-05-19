<?php

use App\Concerns\PasswordValidationRules;

uses(Tests\TestCase::class);

// Concrete test class using the trait
$subject = new class {
    use PasswordValidationRules;

    public function getPasswordRules(): array
    {
        return $this->passwordRules();
    }

    public function getCurrentPasswordRules(): array
    {
        return $this->currentPasswordRules();
    }
};

describe('PasswordValidationRules trait', function () use ($subject) {
    it('passwordRules starts with required and string', function () use ($subject) {
        $rules = $subject->getPasswordRules();
        expect($rules[0])->toBe('required');
        expect($rules[1])->toBe('string');
        expect(in_array('confirmed', $rules))->toBeTrue();
    });

    it('currentPasswordRules contains required string current_password', function () use ($subject) {
        $rules = $subject->getCurrentPasswordRules();
        expect($rules)->toContain('required');
        expect($rules)->toContain('string');
        expect($rules)->toContain('current_password');
    });
});
