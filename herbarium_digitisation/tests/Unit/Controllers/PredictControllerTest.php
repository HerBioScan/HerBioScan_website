<?php

use App\Http\Controllers\PredictController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;

uses(Tests\TestCase::class);

afterEach(fn() => Mockery::close());

describe('PredictController::identify', function () {
    it('returns 400 when no file uploaded', function () {
        $ctrl     = new PredictController();
        $request  = Request::create('/predict', 'POST');

        $response = $ctrl->identify($request);

        expect($response->getStatusCode())->toBe(400);
        expect($response->getData(true)['error'])->toBe('No file uploaded');
    });

    it('returns 500 when AI service fails', function () {
        Config::set('services.identification_pipeline.url', 'http://ai-service');
        Http::fake(['http://ai-service/*' => Http::response([], 500)]);

        $tmpFile = tempnam(sys_get_temp_dir(), 'predict_test_');
        file_put_contents($tmpFile, 'fake-image');

        $uploadedFile = new \Illuminate\Http\UploadedFile(
            $tmpFile, 'test.jpg', 'image/jpeg', null, true
        );

        $request = Request::create('/predict', 'POST');
        $request->files->set('file', $uploadedFile);

        $ctrl     = new PredictController();
        $response = $ctrl->identify($request);

        expect($response->getStatusCode())->toBe(500);
        expect($response->getData(true)['error'])->toBe('AI service failed');

        unlink($tmpFile);
    });

    it('returns predictions on successful AI response', function () {
        Config::set('services.identification_pipeline.url', 'http://ai-service');
        Http::fake([
            'http://ai-service/*' => Http::response([
                ['species' => 'Rosa canina', 'confidence' => 0.95, 'class_index' => 1],
            ], 200),
        ]);

        $tmpFile = tempnam(sys_get_temp_dir(), 'predict_test_');
        file_put_contents($tmpFile, 'fake-image');

        $uploadedFile = new \Illuminate\Http\UploadedFile(
            $tmpFile, 'test.jpg', 'image/jpeg', null, true
        );

        $request = Request::create('/predict', 'POST');
        $request->files->set('file', $uploadedFile);

        $ctrl     = new PredictController();
        $response = $ctrl->identify($request);

        expect($response->getStatusCode())->toBe(200);
        $data = $response->getData(true);
        expect($data)->toHaveKey('predictions');
        expect($data['predictions'][0]['name'])->toBe('Rosa canina');

        unlink($tmpFile);
    });
});

describe('PredictController::heatmap', function () {
    it('returns 400 when no file uploaded', function () {
        $ctrl    = new PredictController();
        $request = Request::create('/heatmap', 'POST');

        $response = $ctrl->heatmap($request);

        expect($response->getStatusCode())->toBe(400);
        expect($response->getData(true)['error'])->toBe('No file uploaded');
    });
});
