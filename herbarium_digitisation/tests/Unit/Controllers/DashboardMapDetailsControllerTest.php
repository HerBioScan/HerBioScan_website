<?php

use App\Http\Controllers\DashboardController;
use App\Http\Controllers\MapController;
use App\Http\Controllers\DetailsController;
use App\Models\HerbariumSheets;
use Illuminate\Http\Request;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(Tests\TestCase::class, RefreshDatabase::class);

describe('DashboardController::getDashboardData', function () {
    it('returns a JSON response with gallery and recent keys', function () {
        // No rows in DB → returns empty arrays, but structure is correct
        $ctrl     = new DashboardController();
        $response = $ctrl->getDashboardData();

        expect($response)->toBeInstanceOf(\Illuminate\Http\JsonResponse::class);
        $data = $response->getData(true);
        expect($data)->toHaveKeys(['gallery', 'recent']);
    });
});

describe('MapController::getSpecimens', function () {
    it('returns a JSON response array', function () {
        $ctrl     = new MapController();
        $response = $ctrl->getSpecimens();

        expect($response)->toBeInstanceOf(\Illuminate\Http\JsonResponse::class);
        expect($response->getData(true))->toBeArray();
    });
});

describe('DetailsController::show', function () {
    it('returns an Inertia response', function () {
        $request = Request::create('/details?scientific_name=Rosa+canina', 'GET');
        $request->query->set('scientific_name', 'Rosa canina');

        $ctrl     = new DetailsController();
        $response = $ctrl->show($request);

        expect($response)->toBeInstanceOf(\Inertia\Response::class);
    });
});
