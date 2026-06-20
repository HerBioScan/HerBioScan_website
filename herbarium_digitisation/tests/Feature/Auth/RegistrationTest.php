<?php

test('registration screen can be rendered', function () {
    $response = $this->get(route('register'));

    $response->assertOk();
});

test('new users can register', function () {
    $response = $this->post('/register', [
        'name' => 'Test User',
        'email' => 'test@example.com',
        'password' => 'Test@1234!',
        'password_confirmation' => 'Test@1234!',
    ]);

    $this->assertGuest();
    $response->assertRedirect('/login');
});
