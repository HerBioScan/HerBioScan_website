<?php

test('registration screen can be rendered', function () {
    $response = $this->get(route('register'));

    $response->assertOk();
});

test('new users can request an account', function () {
    $response = $this->post('/register', [
        'email' => 'test@example.com',
    ]);

    $this->assertGuest();
    $response->assertSessionHasNoErrors()->assertRedirect();
    $this->assertDatabaseHas('users', ['email' => 'test@example.com', 'status' => 'pending']);
});
