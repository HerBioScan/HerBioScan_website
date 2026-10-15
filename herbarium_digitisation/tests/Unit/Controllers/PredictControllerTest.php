<?php

use App\Models\IdentificationRequest;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;

uses(Tests\TestCase::class, RefreshDatabase::class);

describe('PredictController::identify', function () {
    it('requires authentication', function () {
        $this->postJson('/api/identify', [])->assertStatus(401);
    });

    describe('when authenticated', function () {
        beforeEach(function () {
            // /api/identify is behind the auth middleware and stores to the s3 disk.
            Storage::fake('s3');
            Queue::fake();
            $this->actingAs(User::factory()->create());
        });

        it('returns 422 when no file uploaded', function () {
            $this->postJson('/api/identify', [])->assertStatus(422);
        });

        it('creates identification request and returns request_id when file uploaded', function () {
            $response = $this->postJson('/api/identify', [
                'file' => UploadedFile::fake()->image('test.jpg'),
            ]);

            $response->assertStatus(200);
            $response->assertJsonStructure(['request_id']);
            expect(IdentificationRequest::find($response->json('request_id')))->not->toBeNull();
        });
    });
});
