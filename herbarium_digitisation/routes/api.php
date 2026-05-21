<?php

use App\Http\Controllers\Api\DigitisationJobCallbackController;
use App\Http\Controllers\Api\ImageQualityCheckCallbackController;
use App\Http\Controllers\Api\OcrJobCallbackController;
use App\Http\Middleware\VerifyCallbackToken;
use App\Http\Middleware\VerifyIqcCallbackToken;
use App\Http\Middleware\VerifyOcrCallbackToken;
use Illuminate\Support\Facades\Route;
use App\Http\Controllers\PredictController;
use App\Http\Controllers\PredictionDashboardController;
use App\Http\Controllers\IdentificationSpeciesController;
use Inertia\Inertia;
/*
|--------------------------------------------------------------------------
| Internal Callback Routes
|--------------------------------------------------------------------------
|
| These routes are called by the LeafMachine2 microservice, not by a
| browser session.  They are protected by a shared bearer token only
| (VerifyCallbackToken middleware) — no CSRF or session auth.
|
*/

Route::middleware(VerifyCallbackToken::class)
    ->prefix('internal/leafmachine/jobs')
    ->group(function () {
        Route::post('{jobId}/status', [DigitisationJobCallbackController::class, 'status'])
            ->name('lm2.callback.status');
    });

Route::middleware(VerifyIqcCallbackToken::class)
    ->prefix('internal/iqc/jobs')
    ->group(function () {
        Route::post('{jobId}/status', [ImageQualityCheckCallbackController::class, 'status'])
            ->name('iqc.callback.status');
    });

Route::middleware(VerifyOcrCallbackToken::class)
    ->prefix('internal/ocr/jobs')
    ->group(function () {
        Route::post('{jobId}/status', [OcrJobCallbackController::class, 'status'])
            ->name('ocr.callback.status');
    });


Route::post('/identify', [PredictController::class, 'identify']);
Route::get('/identification-status/{id}',[PredictController::class, 'status']);
Route::get('/identification/{id}', function ($id) {
    return Inertia::render('user/identification', [
        'id' => $id
    ]);
});
Route::post('/confirm-identification', [PredictController::class, 'confirmIdentification']);


Route::get('/species-labels', [IdentificationSpeciesController::class, 'index']);

Route::get('/identification-dashboard', [PredictionDashboardController::class, 'index']);
