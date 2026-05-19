<?php

use App\Models\User;

uses(Tests\TestCase::class);

describe('User model', function () {
    it('has expected fillable fields', function () {
        $user = new User();
        expect($user->getFillable())->toContain('name', 'email', 'password');
    });

    it('hides password and remember_token', function () {
        $user = new User();
        expect($user->getHidden())->toContain('password', 'remember_token');
    });

    it('casts email_verified_at as datetime', function () {
        $user = new User();
        expect($user->getCasts())->toHaveKey('email_verified_at');
    });

    it('casts password as hashed', function () {
        $user = new User();
        expect($user->getCasts())->toHaveKey('password', 'hashed');
    });
});
