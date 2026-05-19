<?php

use App\Actions\Fortify\CreateNewUser;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Validation\ValidationException;

uses(Tests\TestCase::class, RefreshDatabase::class);

describe('CreateNewUser action', function () {
    it('can be instantiated', function () {
        expect(new CreateNewUser())->toBeInstanceOf(CreateNewUser::class);
    });

    it('throws ValidationException when email is missing', function () {
        // email missing → required fails before unique runs → no DB query needed
        $action = new CreateNewUser();
        expect(fn() => $action->create([
            'name'                  => 'Test User',
            'password'              => 'Password1!',
            'password_confirmation' => 'Password1!',
        ]))->toThrow(ValidationException::class);
    });

    it('throws ValidationException when password confirmation does not match', function () {
        // confirmed rule fails → no DB insert → no DB needed for this field
        $action = new CreateNewUser();
        expect(fn() => $action->create([
            'name'                  => 'Test User',
            'email'                 => 'x@example.com',
            'password'              => 'Password1!',
            'password_confirmation' => 'WrongPassword!',
        ]))->toThrow(ValidationException::class);
    });

    it('throws ValidationException when name exceeds max length', function () {
        $action = new CreateNewUser();
        expect(fn() => $action->create([
            'name'                  => str_repeat('a', 256),
            'email'                 => 'x@example.com',
            'password'              => 'Password1!',
            'password_confirmation' => 'Password1!',
        ]))->toThrow(ValidationException::class);
    });
});
