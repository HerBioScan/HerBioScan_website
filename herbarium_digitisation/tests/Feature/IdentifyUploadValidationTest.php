<?php

use App\Models\User;
use Illuminate\Http\UploadedFile;

it('rejects non-image uploads to /api/identify', function () {
    $this->actingAs(User::factory()->create())
        ->postJson('/api/identify', ['file' => UploadedFile::fake()->create('notes.txt', 1, 'text/plain')])
        ->assertUnprocessable()
        ->assertJsonValidationErrors('file');
});
