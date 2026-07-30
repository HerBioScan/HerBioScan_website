<?php

use App\Models\User;

it('rejects a guest requesting a mobile scan link', function () {
    $response = $this->getJson('/api/mobile-scan-link');

    $response->assertStatus(401);
});

it('mints a signed scan link carrying the logged-in user id', function () {
    $user = User::factory()->create();

    $response = $this->actingAs($user)->getJson('/api/mobile-scan-link');

    $response->assertOk()
        ->assertJsonStructure(['url', 'expires_in']);

    expect($response->json('expires_in'))->toBe(3600);

    $url = $response->json('url');

    expect($url)->toContain(route('mobile.scan', [], false));

    parse_str((string) parse_url($url, PHP_URL_QUERY), $query);

    expect((int) $query['uid'])->toBe($user->getAuthIdentifier());
    expect($query)->toHaveKeys(['signature', 'expires']);
});
