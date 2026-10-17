<?php

use App\Http\Controllers\Api\ColourCorrectionCallbackController;
use App\Http\Controllers\Api\DigitisationDetectionReviewController;
use App\Http\Controllers\Api\DigitisationJobCallbackController;
use App\Http\Controllers\Api\DigitisationResegmentCallbackController;
use App\Http\Controllers\Api\ImageQualityCheckCallbackController;
use App\Http\Controllers\Api\OcrJobCallbackController;
use App\Http\Controllers\Api\PcdRetrainCallbackController;
use App\Http\Middleware\VerifyCallbackToken;
use App\Http\Middleware\VerifyColourCorrectionCallbackToken;
use App\Http\Middleware\VerifyIqcCallbackToken;
use App\Http\Middleware\VerifyOcrCallbackToken;
use Illuminate\Support\Facades\Route;
use App\Http\Controllers\IdentificationSpeciesController;

use App\Http\Controllers\SpeciesLookupController;
use App\Http\Controllers\GeonameLookupController;


/*
|--------------------------------------------------------------------------
| Internal Callback Routes
|--------------------------------------------------------------------------
|
| These routes are called by the HerbaScan microservice, not by a
| browser session.  They are protected by a shared bearer token only
| (VerifyCallbackToken middleware) — no CSRF or session auth.
|
*/

Route::middleware(VerifyCallbackToken::class)
    ->prefix('internal/herbascan/jobs')
    ->group(function () {
        Route::post('{jobId}/status', [DigitisationJobCallbackController::class, 'status'])
            ->name('herbascan.callback.status');

        // A re-segmentation of corrected boxes finished. Not the status callback: the job is
        // already completed and that one would replace every measurement.
        Route::post('{jobId}/resegment', DigitisationResegmentCallbackController::class)
            ->name('herbascan.callback.resegment');

        // Stage 2 (Herbascan side) doesn't call this yet — Herbascan pauses
        // each image after YOLO detection and before segmentation, ships
        // the raw boxes here, and waits for HerbascanService::resumeDetectionReview()
        // once a human accepts them in annotate.tsx.
        Route::post('{jobId}/images/{imageId}/detections', [DigitisationDetectionReviewController::class, 'store'])
            ->name('herbascan.callback.detections');
    });

// Sibling of the internal/herbascan/jobs group above, not nested under it —
// that prefix's route shape is already {jobId}/status and nesting would
// collide. Reuses VerifyCallbackToken::class as-is (same secret,
// services.herbascan.callback_token — no new middleware/config needed).
Route::middleware(VerifyCallbackToken::class)
    ->prefix('internal/herbascan/pcd-retrain')
    ->group(function () {
        Route::post('{runId}/status', [PcdRetrainCallbackController::class, 'status'])
            ->name('herbascan.pcd-retrain.callback.status');
    });

Route::middleware(VerifyIqcCallbackToken::class)
    ->prefix('internal/iqc/jobs')
    ->group(function () {
        Route::post('{jobId}/status', [ImageQualityCheckCallbackController::class, 'status'])
            ->name('iqc.callback.status');
    });

Route::middleware(VerifyColourCorrectionCallbackToken::class)
    ->prefix('internal/colour-correction/jobs')
    ->group(function () {
        Route::post('{jobId}/status', [ColourCorrectionCallbackController::class, 'status'])
            ->name('colour-correction.callback.status');
    });

Route::middleware(VerifyOcrCallbackToken::class)
    ->prefix('internal/ocr/jobs')
    ->group(function () {
        Route::post('{jobId}/status', [OcrJobCallbackController::class, 'status'])
            ->name('ocr.callback.status');
    });


Route::get('/species-labels', [IdentificationSpeciesController::class, 'index']);

Route::get('/species-check', [SpeciesLookupController::class, 'check']);

Route::get('/geoname-lookup', [GeonameLookupController::class, 'resolve']);