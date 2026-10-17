<?php

use App\Http\Controllers\AdminAccountController;
use App\Http\Controllers\AdminPcdRetrainController;
use App\Http\Controllers\AdminPipelineSettingsController;
use App\Http\Controllers\AnnotationBatchController;
use App\Http\Controllers\AnnotationController;
use App\Http\Controllers\AuthController;
use App\Http\Controllers\DetailsController;
use App\Http\Controllers\DigitisationController;
use App\Http\Controllers\PredictionDashboardController;
use App\Http\Controllers\DigitisationResultController;
use App\Http\Controllers\EnvironmentalConditionController;
use App\Http\Controllers\LabelController;
use App\Http\Controllers\MapController;
use App\Http\Controllers\MobileScanController;
use App\Http\Controllers\NotificationController;
use App\Http\Controllers\PcdAnnotationController;
use App\Http\Controllers\PredictController;
use App\Http\Controllers\SegmentationEditController;
use App\Http\Controllers\SegmentationReviewController;
use App\Http\Controllers\ServiceStatusController;
use App\Http\Controllers\SpeciesController;
use App\Http\Controllers\SpeciesDistributionController;
use App\Http\Controllers\StatsController;
use App\Http\Controllers\TwoFactorProfileController;
use App\Http\Controllers\UserProfileController;
use App\Http\Controllers\WfoImportController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Inertia\Inertia;

Route::middleware('auth')->group(function () {
    Route::post('/api/identify', [PredictController::class, 'identify']);
    Route::post('/api/identify/{id}/retry', [PredictController::class, 'retry']);
    Route::post('/api/confirm-identification', [PredictController::class, 'confirmIdentification']);
    Route::get('/api/identification-status/{id}', [PredictController::class, 'status']);
    Route::get('/api/identification-dashboard', [PredictionDashboardController::class, 'index']);
    Route::get('/api/user/notifications', [NotificationController::class, 'index']);
    Route::post('/api/user/notifications/mark-read', [NotificationController::class, 'markAllRead']);
    Route::post('/api/user/notifications/{id}/mark-read', [NotificationController::class, 'markOneRead']);
    Route::get('/api/service-status', [ServiceStatusController::class, 'index'])->name('service-status');
    Route::inertia('/', 'user/dashboard')->name('dashboard');
    Route::inertia('/identification', 'user/identification')->name('identification');
    Route::inertia('/digitisation1', 'user/digitisation1')->name('digitisation1');
    Route::inertia('/digitisation/review', 'user/job-review')->name('digitisation.review');
    Route::inertia('/map', 'user/map')->name('map');
    Route::inertia('/plantdetail', 'user/plantdetail')->name('plantdetail');
    Route::inertia('/species-distribution', 'user/speciesdistribution')->name('species-distribution');
    Route::get('/species', [SpeciesController::class, 'index'])->name('species.index');
    Route::get('/species/{plantId}', [SpeciesController::class, 'show'])->name('species.show');
    Route::inertia('/job', 'user/job')->name('job');

    // Segmentation review (what HerbaScan segmented, per sheet). Distinct from /digitisation/review,
    // which is the image-quality (IQC) review. Any signed-in user can read; the edit routes below
    // return 403 unless the user owns the job or is an admin (enforced in the controller).
    Route::get('/digitisation/jobs/{externalJobId}/segmentation', [SegmentationReviewController::class, 'page'])
        ->name('segmentation.review');
    Route::get('/api/segmentation-review/{externalJobId}', [SegmentationReviewController::class, 'sheets'])
        ->name('segmentation.review.sheets');
    Route::get('/api/segmentation-review/{externalJobId}/images/{imageId}', [SegmentationReviewController::class, 'sheet'])
        ->name('segmentation.review.sheet');
    Route::get('/api/segmentation-review/{externalJobId}/images/{imageId}/image', [SegmentationReviewController::class, 'image'])
        ->name('segmentation.review.image');
    Route::get('/api/digitisation/jobs/{externalJobId}/measurements.csv', [SegmentationReviewController::class, 'measurementsCsv'])
        ->name('segmentation.review.csv');

    $sheetEdit = '/api/segmentation-review/{externalJobId}/images/{imageId}';
    Route::post("{$sheetEdit}/accept", [SegmentationEditController::class, 'accept'])->name('segmentation.edit.accept');
    Route::post("{$sheetEdit}/reopen", [SegmentationEditController::class, 'reopen'])->name('segmentation.edit.reopen');
    Route::delete("{$sheetEdit}/components/{componentId}", [SegmentationEditController::class, 'deleteComponent'])
        ->name('segmentation.edit.delete');
    Route::post("{$sheetEdit}/components/{componentId}/restore", [SegmentationEditController::class, 'restoreComponent'])
        ->name('segmentation.edit.restore');
    Route::put("{$sheetEdit}/components/{componentId}/polygon", [SegmentationEditController::class, 'savePolygon'])
        ->name('segmentation.edit.polygon');
    Route::put("{$sheetEdit}/scale", [SegmentationEditController::class, 'setScale'])->name('segmentation.edit.scale');
    Route::delete("{$sheetEdit}/scale", [SegmentationEditController::class, 'resetScale'])->name('segmentation.edit.scale.reset');
    Route::put("{$sheetEdit}/boxes", [SegmentationEditController::class, 'stageBoxes'])->name('segmentation.edit.boxes');
    Route::post('/api/segmentation-review/{externalJobId}/resegment', [SegmentationEditController::class, 'resegment'])
        ->name('segmentation.edit.resegment');
    Route::inertia('/history', 'user/history')->name('history');
    // Route::inertia('/profile', 'user/profile')->name('profile');
    Route::get('/profile', function () {
        $user = auth()->user();

        return Inertia::render('user/profile', [
            'twoFactorEnabled' => ! is_null($user->two_factor_secret),
            'twoFactorConfirmed' => ! is_null($user->two_factor_confirmed_at),
            'status' => session('status'),
        ]);
    })->name('profile');
    Route::post('/profile/two-factor', [TwoFactorProfileController::class, 'enable'])
        ->middleware('password.confirm')
        ->name('profile.two-factor.enable');
    Route::delete('/profile/two-factor', [TwoFactorProfileController::class, 'disable'])->name('profile.two-factor.disable');
    Route::post('/profile/two-factor/confirm', [TwoFactorProfileController::class, 'confirm'])->name('profile.two-factor.confirm');
    Route::get('/profile/two-factor/qr', [TwoFactorProfileController::class, 'qrCode'])->name('profile.two-factor.qr');
    Route::get('/profile/two-factor/recovery-codes', [TwoFactorProfileController::class, 'recoveryCodes'])->name('profile.two-factor.recovery-codes');
    Route::get('/profile/two-factor/password-confirmed', function (Request $request) {
        return response()->json([
            'confirmed' => $request->session()->has('auth.password_confirmed_at') &&
                (time() - $request->session()->get('auth.password_confirmed_at', 0)) < config('auth.password_timeout', 10800),
        ]);
    })->name('profile.two-factor.password-confirmed');
    Route::post('/profile', [UserProfileController::class, 'update'])->name('profile.update.user');
    Route::patch('/profile/locale', [UserProfileController::class, 'updateLocale'])->name('profile.locale');
    Route::inertia('/stats', 'user/stats')->name('stats');

    Route::get('/manual-annotation', [AnnotationController::class, 'index'])->name('annotation');

    Route::get('/labels', [LabelController::class, 'index'])->name('labels.index');
    Route::get('/api/labels/sheets/{sheet}', [LabelController::class, 'sheetFields'])->name('labels.sheets.fields');
    Route::get('/api/labels/history', [LabelController::class, 'history'])->name('labels.history');
    Route::post('/api/labels/history', [LabelController::class, 'logGeneration'])->name('labels.history.store');

    Route::get('/api/annotations/export', [AnnotationController::class, 'export'])->name('annotations.export');
    Route::get('/api/annotations/{annotation}', [AnnotationController::class, 'show'])->name('annotations.show');
    Route::get('/api/annotations/{annotation}/export', [AnnotationController::class, 'exportOne'])->name('annotations.export.one');
    Route::post('/api/annotations', [AnnotationController::class, 'store'])->name('annotations.store');
    Route::put('/api/annotations/{annotation}', [AnnotationController::class, 'update'])->name('annotations.update');
    Route::delete('/api/annotations/{annotation}', [AnnotationController::class, 'destroy'])->name('annotations.destroy');

    Route::get('/api/annotation-batches', [AnnotationBatchController::class, 'index'])->name('annotation-batches.index');
    Route::post('/api/annotation-batches', [AnnotationBatchController::class, 'store'])->name('annotation-batches.store');
    Route::get('/api/annotation-batches/{batch}', [AnnotationBatchController::class, 'show'])->name('annotation-batches.show');
    Route::post('/api/annotation-batches/{batch}/entries', [AnnotationBatchController::class, 'storeEntry'])->name('annotation-batches.entries.store');
    Route::delete('/api/annotation-batches/{batch}', [AnnotationBatchController::class, 'destroy'])->name('annotation-batches.destroy');

    Route::get('/api/pcd-class-samples', [PcdAnnotationController::class, 'classSamples'])->name('pcd.class-samples');
    Route::get('/api/pcd-images/export',[PcdAnnotationController::class, 'export'])->name('pcd-images.export');
    Route::get('/api/pcd-images', [PcdAnnotationController::class, 'index'])->name('pcd-images.index');
    Route::get('/api/pcd-images/{image}', [PcdAnnotationController::class, 'show'])->name('pcd-images.show');
    Route::post('/api/pcd-images', [PcdAnnotationController::class, 'store'])->name('pcd-images.store');
    Route::post('/api/pcd-images/{image}/infer', [PcdAnnotationController::class, 'infer'])->name('pcd-images.infer');
    Route::put('/api/pcd-images/{image}/annotations', [PcdAnnotationController::class, 'saveAnnotations'])->name('pcd-images.annotations.save');
    Route::put('/api/pcd-images/{image}/verify', [PcdAnnotationController::class, 'verify'])->name('pcd-images.verify');
    Route::delete('/api/pcd-images/{image}', [PcdAnnotationController::class, 'destroy'])->name('pcd-images.destroy');
    Route::post('/api/pcd-images/bulk-delete', [PcdAnnotationController::class, 'bulkDestroy'])->name('pcd-images.bulk-destroy');
});

Route::get('/admin/admin_dashboard', [AdminAccountController::class, 'index'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin_dashboard');

Route::get('/admin/users/{user}/edit', [AdminAccountController::class, 'edit'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.users.edit');

Route::put('/admin/users/{user}', [AdminAccountController::class, 'update'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.users.update');

Route::get('/admin/users/create', [AdminAccountController::class, 'create'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.users.create');

Route::post('/admin/users', [AdminAccountController::class, 'store'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.users.store');

Route::post('/admin/users/{user}/approve', [AdminAccountController::class, 'approve'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.users.approve');

Route::delete('/admin/users/{user}/decline', [AdminAccountController::class, 'decline'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.users.decline');

Route::get('/admin/wfo-import', [WfoImportController::class, 'index'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.wfo_import');

Route::get('/admin/pipeline-settings', [AdminPipelineSettingsController::class, 'index'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.pipeline_settings');

Route::post('/admin/pipeline-settings', [AdminPipelineSettingsController::class, 'update'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.pipeline_settings.update');

Route::post('/admin/wfo-import', [WfoImportController::class, 'store'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.wfo_import.store');

Route::get('/admin/pcd-retrain', [AdminPcdRetrainController::class, 'index'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.pcd_retrain');

Route::post('/admin/pcd-retrain', [AdminPcdRetrainController::class, 'store'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.pcd_retrain.store');

Route::post('/admin/pcd-retrain/import', [AdminPcdRetrainController::class, 'importDataset'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.pcd_retrain.import');

Route::post('/admin/pcd-retrain/{run}/sync', [AdminPcdRetrainController::class, 'sync'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.pcd_retrain.sync');

Route::post('/admin/pcd-retrain/{run}/cancel', [AdminPcdRetrainController::class, 'cancel'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.pcd_retrain.cancel');

Route::post('/admin/pcd-retrain/{run}/retry', [AdminPcdRetrainController::class, 'retry'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.pcd_retrain.retry');

Route::get('/admin/pcd-retrain/{run}/images', [AdminPcdRetrainController::class, 'images'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.pcd_retrain.images');

Route::post('/admin/pcd-retrain/{run}/promote', [AdminPcdRetrainController::class, 'promote'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.pcd_retrain.promote');

Route::post('/admin/pcd-retrain/{run}/discard', [AdminPcdRetrainController::class, 'discard'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.pcd_retrain.discard');

Route::get('/admin/pipeline-settings', [AdminPipelineSettingsController::class, 'index'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.pipeline_settings');

Route::post('/admin/pipeline-settings', [AdminPipelineSettingsController::class, 'update'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.pipeline_settings.update');

Route::post('/admin/pipeline-settings/pcd-retrain-threshold', [AdminPipelineSettingsController::class, 'updatePcdRetrainThreshold'])
    ->middleware(['auth', 'is_admin'])
    ->name('admin.pipeline_settings.pcd_retrain_threshold');

// Authentication Routes
Route::get('/register', [AuthController::class, 'registerPage'])->name('register');
Route::post('/register', [AuthController::class, 'register']);
// Throttle: 5 attempts per minute per IP to limit brute-force attacks
Route::post('/login', [AuthController::class, 'login'])->middleware('throttle:5,1')->name('login.store');
// Route::get('/login', [AuthController::class, 'loginPage'])->name('login');
Route::get('/forgot-password', [AuthController::class, 'forgotPasswordPage'])->middleware('guest')->name('password.request');
Route::post('/forgot-password', [AuthController::class, 'forgotPassword'])->middleware('guest')->name('password.email');
Route::get('/reset-password/{token}', [AuthController::class, 'resetPasswordPage'])->middleware('guest')->name('password.reset');
Route::post('/reset-password', [AuthController::class, 'resetPassword'])->middleware('guest')->name('password.update');
// Like Fortify's default: only show the challenge while a password-verified login is pending.
Route::get('/two-factor-challenge', fn (Request $request) => $request->session()->has('login.id')
    ? Inertia::render('auth/two-factor-challenge')
    : redirect()->route('login'))->name('two-factor.login')->middleware('guest');

// identification service route
// Route::post('/api/identify', [PredictController::class, 'identify']);
// Route::post('/api/heatmap', [PredictController::class, 'heatmap']);
// // save inferenve result
// Route::post('/api/inference/save', [PredictController::class, 'store']);
// // database endpoint to fetch all result
// Route::get('/api/history', [PredictController::class, 'history']);
Route::get('/identification/{id}', function ($id) {
    return Inertia::render('user/identification', [
        'id' => $id,
    ]);
});

// map
Route::get('/herbarium-sheets', [MapController::class, 'getSpecimens']);
// plant detail
Route::get('/plant-details', [DetailsController::class, 'show']);
Route::get('/api/herbarium-sheets/{sheetId}/original-preview', [DetailsController::class, 'originalPreview'])
    ->name('herbarium-sheets.original-preview');

// ─── Species Distribution ──────────────────────────────────────────────────
Route::get('/api/species-distribution', [SpeciesDistributionController::class, 'index']);
Route::get('/api/species-distribution/{plant}', [SpeciesDistributionController::class, 'show']);
Route::get('/api/environmental-conditions', [EnvironmentalConditionController::class, 'show']);
// home
Route::get('/home-data', [StatsController::class, 'getDashboardData']);
// stats
Route::get('/stats-data', [StatsController::class, 'getStats']);
Route::get('/stats-records', [StatsController::class, 'getRecords']);

// ─── Digitisation ────────────────────────────────────────────────────────────
// Every route in this block needs a logged-in user. It used to sit outside the auth groups, so guests
// could list, view, upload, delete and re-run jobs. Ownership is not checked here: any signed-in user can
// still reach any job (owner/admin rules apply to the segmentation review endpoints).
Route::middleware('auth')->group(function () {
    Route::get('/digitisation', [DigitisationController::class, 'index'])
        ->name('digitisation');
    Route::post('/digitisation', [DigitisationController::class, 'store'])
        ->name('digitisation.store');
    Route::get('/api/digitisation/jobs', [DigitisationController::class, 'jobsSummary'])
        ->name('digitisation.jobs.index');
    Route::get('/api/digitisation/jobs/{externalJobId}/status', [DigitisationController::class, 'status'])
        ->name('digitisation.jobs.status');
    Route::post('/api/digitisation/jobs/{externalJobId}/submit', [DigitisationController::class, 'submitAcceptedBatch'])
        ->name('digitisation.jobs.submit');
    Route::post('/api/digitisation/jobs/{externalJobId}/retry', [DigitisationController::class, 'retryFailedJob'])
        ->name('digitisation.jobs.retry');
    Route::delete('/api/digitisation/jobs/{externalJobId}', [DigitisationController::class, 'destroyPendingReview'])
        ->name('digitisation.jobs.destroy');
    Route::post('/api/digitisation/jobs/{externalJobId}/detection-review/resume-remaining', [DigitisationController::class, 'resumeDetectionReview'])
        ->name('digitisation.jobs.detection_review.resume_remaining');
    Route::get('/api/digitisation/jobs/{externalJobId}/ocr-results', [DigitisationController::class, 'ocrResults'])
        ->name('digitisation.jobs.ocr-results');
    Route::get('/api/digitisation/jobs/{externalJobId}/outputs', [DigitisationController::class, 'outputs'])
        ->name('digitisation.jobs.outputs');
    Route::get('/api/digitisation/jobs/{externalJobId}/images/{imageId}/preview', [DigitisationController::class, 'imagePreview'])
        ->name('digitisation.jobs.images.preview');
    Route::get('/api/digitisation/jobs/{externalJobId}/images/{imageId}/corrected-preview', [DigitisationController::class, 'correctedImagePreview'])
        ->name('digitisation.jobs.images.corrected-preview');
    Route::get('/api/digitisation/jobs/{externalJobId}/artifacts/{artifactId}/preview', [DigitisationController::class, 'artifactPreview'])
        ->name('digitisation.jobs.artifacts.preview');
    Route::post('/api/digitisation/jobs/{externalJobId}/images/{imageId}/details', [DigitisationController::class, 'saveImageDetails'])
        ->name('digitisation.jobs.images.details.save');
    Route::patch('/api/digitisation/jobs/{externalJobId}/images/{imageId}/correction', [DigitisationController::class, 'saveImageCorrection'])
        ->name('digitisation.jobs.images.correction.save');
    Route::delete('/api/digitisation/jobs/{externalJobId}/images/{imageId}/herbarium-sheet', [DigitisationController::class, 'removeHerbariumSheet'])
        ->name('digitisation.jobs.images.herbarium_sheet.remove');

    // Result file proxy-download
    Route::get('/digitisation/{job}/results/{filename}', [DigitisationResultController::class, 'download'])
        ->where('filename', '.+')
        ->name('digitisation.results.download');

    // JSON preview and import endpoints (consumed by the frontend via fetch)
    Route::get('/api/digitisation/{job}/results/json', [DigitisationResultController::class, 'show'])
        ->name('digitisation.results.show');
    Route::post('/api/digitisation/{job}/results', [DigitisationResultController::class, 'store'])
        ->name('digitisation.results.store');
});

// ─── Mobile phone-scan upload ──────────────────────────────────────────────────
// The link is minted for a logged-in desktop user (their id travels in the
// signature); the phone itself never logs in, it just carries the signed URL.
Route::middleware('auth')->group(function () {
    Route::get('/api/mobile-scan-link', [MobileScanController::class, 'link'])
        ->middleware('throttle:20,1')
        ->name('mobile.scan.link');
    Route::post('/api/mobile-scan-link/capture', [MobileScanController::class, 'requestCapture'])
        ->middleware('throttle:60,1')
        ->name('mobile.scan.capture');
});
Route::get('/scan', [MobileScanController::class, 'show'])
    ->middleware(['signed', 'throttle:30,1'])
    ->name('mobile.scan');
Route::post('/scan', [MobileScanController::class, 'store'])
    ->middleware(['signed', 'throttle:30,1']);
// Live connect/photo-taken pings for the desktop-side status view — higher
// throttle since the live camera view polls this every 800ms (~75/min) while open.
Route::post('/scan/status', [MobileScanController::class, 'status'])
    ->middleware(['signed', 'throttle:150,1'])
    ->name('mobile.scan.status');

Route::inertia('/register', 'auth/register')->name('register');
Route::inertia('/login', 'auth/login')->name('login');
require __DIR__.'/settings.php';
