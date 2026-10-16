<?php

namespace Database\Seeders;

use App\Models\ExtractJob;
use App\Models\ExtractJobImage;
use App\Models\PcdRetrainRun;
use App\Models\User;
use App\Services\UploadStorageService;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Hash;

/**
 * Extra fixtures for the Playwright suite only (tests/e2e). Run after DatabaseSeeder by the
 * e2e webServer command in playwright.config.ts; not part of DatabaseSeeder so dev data stays clean.
 * All accounts use password "1234" so specs can log in as them.
 */
class E2eSeeder extends Seeder
{
    public function run(): void
    {
        $accounts = [
            'inactive@example.com' => 'inactive',
            'pending-login@example.com' => 'pending', // never approved: login must be refused
            'pending-approve@example.com' => 'pending',
            'pending-decline@example.com' => 'pending',
            'twofa@example.com' => 'active', // enables 2FA during the auth spec
            'settings@example.com' => 'active', // profile/password/locale changes (browse/profile-settings spec)
        ];

        foreach ($accounts as $email => $status) {
            User::firstOrCreate(
                ['email' => $email],
                [
                    'name' => explode('@', $email)[0],
                    'password' => Hash::make('1234'),
                    'role' => 'fds_staff',
                    'status' => $status,
                ],
            );
        }

        // Finished PCD retrain runs, so the admin page has rows to render and wrong-state
        // guards to hit without Herbascan. Never seed pending/running: that would block Start.
        PcdRetrainRun::firstOrCreate(
            ['external_run_id' => 'e2e-run-failed'],
            ['status' => 'failed', 'epochs' => 5, 'error_message' => 'e2e seeded failure', 'failed_at' => now()],
        );
        PcdRetrainRun::firstOrCreate(
            ['external_run_id' => 'e2e-run-completed'],
            ['status' => 'completed', 'epochs' => 5, 'baseline_weights_sha256' => str_repeat('a', 64), 'completed_at' => now()],
        );

        $this->seedSegmentationReview();
    }

    /**
     * Two jobs for the segmentation review page, owned by the staff user. Both use the same
     * generated sheet (uploads/e2e-review/sheet.jpg, 1000x800: a green hexagon and a red triangle
     * that the seeded polygons trace exactly, so a misaligned overlay is obvious in a screenshot).
     * The second job records a different analysed frame (800x1000), which the page must refuse to
     * draw over the image. Left at the default iqc_status so they stay out of the /job list, whose
     * smoke test counts the 503 jobs from DatabaseSeeder.
     */
    private function seedSegmentationReview(): void
    {
        $staff = User::where('email', 'test@example.com')->first();

        if ($staff === null || ! function_exists('imagecreatetruecolor')) {
            return;
        }

        $relative = 'e2e-review/sheet.jpg';
        $absolute = app(UploadStorageService::class)->absolutePath($relative);
        File::ensureDirectoryExists(dirname($absolute));

        $hexagon = [[300, 150], [420, 150], [480, 250], [420, 350], [300, 350], [240, 250]];
        $triangle = [[600, 500], [760, 500], [680, 360]];

        $sheet = imagecreatetruecolor(1000, 800);
        imagefill($sheet, 0, 0, imagecolorallocate($sheet, 226, 220, 205));
        imagefilledpolygon($sheet, array_merge(...$hexagon), imagecolorallocate($sheet, 70, 140, 70));
        imagefilledpolygon($sheet, array_merge(...$triangle), imagecolorallocate($sheet, 200, 60, 60));
        imagejpeg($sheet, $absolute, 90);

        foreach (['e2e-review-ok' => [1000, 800], 'e2e-review-mismatch' => [800, 1000]] as $externalId => [$width, $height]) {
            $job = ExtractJob::create([
                'external_job_id' => $externalId,
                'job_name' => 'E2E segmentation review',
                'status' => 'completed',
                'user_id' => $staff->user_id,
            ]);

            $image = ExtractJobImage::create([
                'job_id' => $job->job_id,
                'original_filename' => 'sheet.jpg',
                'stored_path' => $relative,
                'accepted_for_submission' => true,
                'review_status' => 'pending',
                'px_per_cm' => 20.0,
                'px_per_cm_source' => 'ruler',
                'analysis_width' => $width,
                'analysis_height' => $height,
                'dropped_detections' => [[
                    'class_id' => 1, 'class_name' => 'leaf_partial', 'bbox_xyxy' => [800, 100, 900, 200],
                    'detector_score' => 0.4, 'reason' => 'filtered_size',
                ]],
                'components_imported_at' => now(),
            ]);

            $image->components()->createMany([
                [
                    'class_id' => 0, 'class_name' => 'leaf_whole', 'bbox_xyxy' => [240, 150, 480, 350],
                    'polygon' => $hexagon, 'detector_score' => 0.9, 'segmentation_score' => 0.97,
                    'leaf_name' => 'sheet__leaf_240-150-480-350', 'area_px' => 36000.0, 'area_cm2' => 90.0,
                ],
                [
                    'class_id' => 5, 'class_name' => 'flower_one', 'bbox_xyxy' => [600, 360, 760, 500],
                    'polygon' => $triangle, 'detector_score' => 0.7, 'segmentation_score' => 0.88,
                    'area_px' => 11200.0, 'area_cm2' => 28.0,
                ],
            ]);
        }
    }
}
