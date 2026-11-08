<?php

namespace Database\Seeders;

use App\Models\ExtractJob;
use App\Models\ExtractJobImage;
use App\Models\PlantMeasurement;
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
            'junior@example.com' => 'active', // junior botanist: reaches only their own records (RBAC specs)
        ];

        foreach ($accounts as $email => $status) {
            User::firstOrCreate(
                ['email' => $email],
                [
                    'name' => explode('@', $email)[0],
                    'password' => Hash::make('1234'),
                    'role' => 'junior_botanist',
                    'status' => $status,
                ],
            );
        }

        // The default session user (UsersSeeder) is a senior botanist, so the browse specs keep seeing every record;
        // junior@example.com covers the own-records-only side.
        User::where('email', 'test@example.com')->update(['role' => 'senior_botanist']);

        $this->seedSegmentationReview();
        $this->seedCallbackJobs();
        $this->seedRotationJob();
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
        $admin = User::where('email', 'admin123@gmail.com')->first();

        if ($staff === null || $admin === null || ! function_exists('imagecreatetruecolor')) {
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

        // ok / mismatch are read-only in the specs; edit is mutated by segmentation-edit.spec.ts (owner: staff);
        // admin is owned by the admin, so the staff user can read it but not change it.
        $jobs = [
            'e2e-review-ok' => [1000, 800, $staff],
            'e2e-review-mismatch' => [800, 1000, $staff],
            'e2e-review-edit' => [1000, 800, $staff],
            'e2e-review-admin' => [1000, 800, $admin],
        ];

        foreach ($jobs as $externalId => [$width, $height, $owner]) {
            $job = ExtractJob::create([
                'external_job_id' => $externalId,
                'job_name' => 'E2E segmentation review',
                'status' => 'completed',
                'user_id' => $owner->user_id,
            ]);

            $image = ExtractJobImage::create([
                'job_id' => $job->job_id,
                'original_filename' => 'sheet.jpg',
                'stored_path' => $relative,
                'accepted_for_submission' => true,
                'review_status' => 'pending',
                'px_per_cm' => 20.0,
                'px_per_cm_source' => 'ruler',
                'px_per_cm_detected' => 20.0,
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

    /**
     * One upload for tests/e2e/pipeline/rotation.spec.ts: a 60x30 sheet, red left half and blue right half, so a
     * clockwise turn is readable from its pixels. Default iqc_status keeps it out of the /job list until the spec
     * plays IQC (that spec runs after browse/pages.spec.ts, which counts the list).
     */
    private function seedRotationJob(): void
    {
        $staff = User::where('email', 'test@example.com')->first();
        if ($staff === null || ! function_exists('imagecreatetruecolor')) {
            return;
        }

        $relative = 'e2e-rotation/sheet.png';
        $absolute = app(UploadStorageService::class)->absolutePath($relative);
        File::ensureDirectoryExists(dirname($absolute));
        File::delete(dirname($absolute).'/upright_sheet.png'); // a previous run's copy

        $sheet = imagecreatetruecolor(60, 30);
        imagefilledrectangle($sheet, 0, 0, 29, 29, imagecolorallocate($sheet, 255, 0, 0));
        imagefilledrectangle($sheet, 30, 0, 59, 29, imagecolorallocate($sheet, 0, 0, 255));
        imagepng($sheet, $absolute);

        $job = ExtractJob::create([
            'external_job_id' => 'e2e-rotation',
            'job_name' => 'E2E rotation',
            'status' => 'pending',
            'user_id' => $staff->user_id,
        ]);
        ExtractJobImage::create([
            'job_id' => $job->job_id,
            'original_filename' => 'sheet.png',
            'stored_path' => $relative,
        ]);
    }

    /**
     * Jobs for tests/e2e/pipeline/callbacks.spec.ts, which plays the microservices by posting to the
     * bearer-token callback routes. One job per scenario so the specs do not depend on each other.
     * All owned by the staff user; they keep the default iqc_status so they stay out of the /job list
     * until a spec's callback moves them (that spec runs after browse/pages.spec.ts, which counts the list).
     */
    private function seedCallbackJobs(): void
    {
        $staff = User::where('email', 'test@example.com')->first();
        if ($staff === null) {
            return;
        }

        $job = fn (string $externalId, array $attributes = []) => ExtractJob::create($attributes + [
            'external_job_id' => $externalId,
            'job_name' => 'E2E callback '.$externalId,
            'status' => 'pending',
            'user_id' => $staff->user_id,
        ]);

        // Herbascan lifecycle (pending -> accepted -> running -> completed) and its edge cases.
        $job('e2e-cb-lifecycle');
        $job('e2e-cb-replay');
        $job('e2e-cb-terminal');

        // A finished job somebody has reviewed: a replayed completion callback must leave it alone.
        $reviewed = $job('e2e-cb-reviewed', ['status' => 'completed', 'success' => 'SUCCESS']);
        $sheet = ExtractJobImage::create([
            'job_id' => $reviewed->job_id,
            'original_filename' => 'reviewed.jpg',
            'stored_path' => 'e2e-review/sheet.jpg',
            'accepted_for_submission' => true,
            'review_status' => 'confirmed',
            'px_per_cm' => 20.0,
            'px_per_cm_source' => 'ruler',
            'analysis_width' => 1000,
            'analysis_height' => 800,
            'components_imported_at' => now(),
        ]);
        $sheet->components()->create([
            'class_id' => 0, 'class_name' => 'leaf_whole', 'bbox_xyxy' => [240, 150, 480, 350],
            'polygon' => [[300, 150], [420, 150], [480, 250], [420, 350], [300, 350], [240, 250]],
            'detector_score' => 0.9, 'segmentation_score' => 0.97, 'leaf_name' => 'reviewed__leaf_1',
            'area_px' => 36000.0, 'area_cm2' => 90.0, 'status' => 'confirmed',
        ]);
        PlantMeasurement::create([
            'job_id' => $reviewed->job_id, 'component_name' => 'reviewed__leaf_1', 'component_type' => 'leaf_whole',
            'area' => 90.0, 'perimeter' => 40.0,
        ]);

        // IQC: one image that passes (a file that exists, as the callback checks) and one that does not.
        $iqc = $job('e2e-cb-iqc');
        foreach ([['good.jpg', 'e2e-review/sheet.jpg'], ['blurry.jpg', 'e2e-cb/blurry.jpg']] as [$name, $path]) {
            ExtractJobImage::create([
                'job_id' => $iqc->job_id, 'original_filename' => $name, 'stored_path' => $path,
                'accepted_for_submission' => false,
            ]);
        }

        // OCR: one image waiting for text.
        $ocr = $job('e2e-cb-ocr', ['status' => 'completed']);
        ExtractJobImage::create([
            'job_id' => $ocr->job_id, 'original_filename' => 'label.jpg', 'stored_path' => 'e2e-review/sheet.jpg',
            'accepted_for_submission' => true,
        ]);
    }
}
