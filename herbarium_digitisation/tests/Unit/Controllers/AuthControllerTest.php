<?php

use App\Http\Controllers\AuthController;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;

uses(Tests\TestCase::class, RefreshDatabase::class);

afterEach(fn() => Mockery::close());

describe('AuthController::registerPage', function () {
    it('returns an Inertia response for the register page', function () {
        $ctrl     = new AuthController();
        $response = $ctrl->registerPage();
        expect($response)->toBeInstanceOf(\Inertia\Response::class);
    });
});

describe('AuthController::register', function () {
    it('creates a pending account request from just an email', function () {
        $response = $this->post('/register', ['email' => 'alice@example.com']);

        $response->assertSessionHasNoErrors()->assertRedirect();
        $this->assertDatabaseHas('users', [
            'email'  => 'alice@example.com',
            'name'   => 'alice',
            'status' => 'pending',
            'role'   => 'junior_botanist',
        ]);
    });

    it('returns validation error when email already registered', function () {
        \App\Models\User::factory()->create(['email' => 'dup@example.com']);

        $response = $this->post('/register', ['email' => 'dup@example.com']);
        $response->assertSessionHasErrors('email');
    });
});

describe('AuthController::login', function () {
    it('redirects on successful login', function () {
        \App\Models\User::factory()->create([
            'email'    => 'login@example.com',
            'password' => bcrypt('Password1!'),
        ]);

        $response = $this->post('/login', [
            'email'    => 'login@example.com',
            'password' => 'Password1!',
        ]);
        $response->assertRedirect();
    });

    it('returns error when email not found', function () {
        $response = $this->post('/login', [
            'email'    => 'nobody@example.com',
            'password' => 'anything',
        ]);
        $response->assertSessionHasErrors('email');
    });
});

describe('AuthController::logout', function () {
    it('logs out authenticated user and redirects', function () {
        $user = \App\Models\User::factory()->create();
        $this->actingAs($user);

        $response = $this->post('/logout');
        $response->assertRedirect('/');
        $this->assertGuest();
    });
});
