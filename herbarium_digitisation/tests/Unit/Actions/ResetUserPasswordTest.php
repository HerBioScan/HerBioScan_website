<?php

use App\Actions\Fortify\ResetUserPassword;
use App\Models\User;
use Illuminate\Validation\ValidationException;

uses(Tests\TestCase::class);

afterEach(fn() => Mockery::close());

describe('ResetUserPassword action', function () {
    it('can be instantiated', function () {
        expect(new ResetUserPassword())->toBeInstanceOf(ResetUserPassword::class);
    });

    it('throws ValidationException when password missing', function () {
        $action = new ResetUserPassword();
        $user   = Mockery::mock(User::class)->makePartial();

        expect(fn() => $action->reset($user, []))->toThrow(ValidationException::class);
    });

    it('throws ValidationException when password not confirmed', function () {
        $action = new ResetUserPassword();
        $user   = Mockery::mock(User::class)->makePartial();

        expect(fn() => $action->reset($user, [
            'password' => 'NewPass1!',
        ]))->toThrow(ValidationException::class);
    });
});
