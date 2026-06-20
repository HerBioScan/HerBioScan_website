<?php

use App\Http\Controllers\PredictController;
use Illuminate\Http\Request;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(Tests\TestCase::class, RefreshDatabase::class);

describe('PredictController::identify', function () {
    it('returns 422 when no file uploaded', function () {
        $response = $this->postJson('/api/identify', []);

        $response->assertStatus(422);
    });

    it('creates identification request and returns request_id when file uploaded', function () {
        $tmpFile = tempnam(sys_get_temp_dir(), 'predict_test_');
        file_put_contents($tmpFile, 'fake-image');

        $uploadedFile = new \Illuminate\Http\UploadedFile(
            $tmpFile, 'test.jpg', 'image/jpeg', null, true
        );

        $response = $this->postJson('/api/identify', ['file' => $uploadedFile]);

        unlink($tmpFile);

        $response->assertStatus(200);
        $response->assertJsonStructure(['request_id']);
    });
});
