<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;

/**
 * Removes the PCD labelling tab and the retraining pipeline: the pcd_* tables, the retrain threshold
 * setting and the detection-review columns on extract_job_images.
 *
 * The labelled data is the one thing here that cannot be rebuilt, so up() writes it to
 * storage/app/pcd-archive/ FIRST and only drops anything once that zip has been written and read back:
 *
 *   - every pcd_images / pcd_annotations / pcd_retrain_runs row as JSON,
 *   - every annotated image with its YOLO label file, under images/<split>/ and labels/<split>/
 *     (all annotated images, verified or not; verified_at is in the JSON),
 *   - manifest.json (counts, class names, anything that could not be fetched).
 *
 * If the archive cannot be completed (storage unreachable, a file missing) the migration stops
 * with nothing dropped. PCD_ARCHIVE_SKIP_IMAGES=true archives the rows only; PCD_ARCHIVE_DIR changes where the zip goes. The image objects in
 * object storage that the archive now holds are deleted afterwards unless PCD_ARCHIVE_KEEP_S3=true.
 */
return new class extends Migration
{
    private const CLASSES = [
        0 => 'leaf_whole', 1 => 'leaf_partial', 2 => 'leaflet', 3 => 'seed_fruit_one', 4 => 'seed_fruit_many',
        5 => 'flower_one', 6 => 'flower_many', 7 => 'bud', 8 => 'specimen', 9 => 'roots', 10 => 'wood',
    ];

    public function up(): void
    {
        $this->archive();

        Schema::dropIfExists('pcd_annotations');
        Schema::dropIfExists('pcd_images');
        Schema::dropIfExists('pcd_retrain_runs');

        if (Schema::hasColumn('pipeline_settings', 'pcd_retrain_threshold')) {
            Schema::table('pipeline_settings', fn (Blueprint $table) => $table->dropColumn('pcd_retrain_threshold'));
        }

        foreach (['detections_payload', 'pcd_resumed_at'] as $column) {
            if (Schema::hasColumn('extract_job_images', $column)) {
                Schema::table('extract_job_images', fn (Blueprint $table) => $table->dropColumn($column));
            }
        }
    }

    public function down(): void
    {
        throw new RuntimeException(
            'Dropping the PCD tables cannot be undone. Their content is in storage/app/pcd-archive/.'
        );
    }

    /**
     * Write the archive zip. Returns its path, or null when there was nothing to archive.
     * Public so it can be run on its own (and tested) without dropping anything.
     */
    public function archive(): ?string
    {
        if (! Schema::hasTable('pcd_images') || DB::table('pcd_images')->count() + DB::table('pcd_retrain_runs')->count() === 0) {
            return null;
        }

        $images = DB::table('pcd_images')->orderBy('image_id')->get();
        $annotations = DB::table('pcd_annotations')->orderBy('annotation_id')->get()->groupBy('pcd_image_id');
        $skipImages = filter_var(env('PCD_ARCHIVE_SKIP_IMAGES', false), FILTER_VALIDATE_BOOL);

        $directory = env('PCD_ARCHIVE_DIR') ?: storage_path('app/pcd-archive');
        if (! is_dir($directory)) {
            mkdir($directory, 0755, true);
        }
        $path = $directory.'/pcd-archive-'.now()->format('Ymd-His').'.zip';

        $zip = new ZipArchive;
        if ($zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            throw new RuntimeException("Could not create the PCD archive at {$path}.");
        }

        $temporary = [];
        $expected = [];
        $archivedPaths = [];
        $missing = [];

        try {
            foreach ($images as $image) {
                $labels = ($annotations[$image->image_id] ?? collect())->map(fn ($a) => sprintf(
                    '%d %.6f %.6f %.6f %.6f', $a->class_id, $a->x_center, $a->y_center, $a->width, $a->height,
                ))->implode("\n");

                if ($skipImages || $labels === '') {
                    continue; // nothing to train from without boxes (the row is in the JSON)
                }

                $split = $image->split ?: 'unsplit';
                $extension = pathinfo($image->storage_path, PATHINFO_EXTENSION) ?: 'jpg';

                $stream = Storage::disk('s3')->readStream($image->storage_path);
                if (! is_resource($stream)) {
                    $missing[] = $image->storage_path;

                    continue;
                }
                $local = tempnam(sys_get_temp_dir(), 'pcd');
                $temporary[] = $local;
                file_put_contents($local, $stream);
                fclose($stream);

                $zip->addFile($local, "images/{$split}/{$image->image_id}.{$extension}");
                $zip->addFromString("labels/{$split}/{$image->image_id}.txt", $labels);
                $expected[] = "images/{$split}/{$image->image_id}.{$extension}";
                $archivedPaths = [...$archivedPaths, $image->storage_path, $image->display_path, $image->thumbnail_path];
            }

            $zip->addFromString('data/pcd_images.json', json_encode($images, JSON_PRETTY_PRINT));
            $zip->addFromString('data/pcd_annotations.json', json_encode($annotations->flatten(), JSON_PRETTY_PRINT));
            $zip->addFromString('data/pcd_retrain_runs.json', json_encode(DB::table('pcd_retrain_runs')->get(), JSON_PRETTY_PRINT));
            $zip->addFromString('classes.txt', implode("\n", self::CLASSES)."\n");
            $zip->addFromString('manifest.json', json_encode([
                'created_at' => now()->toIso8601String(),
                'images' => $images->count(),
                'annotations' => $annotations->flatten()->count(),
                'images_in_zip' => count($expected),
                'images_missing_from_storage' => $missing,
                'images_skipped' => $skipImages ? 'PCD_ARCHIVE_SKIP_IMAGES' : null,
            ], JSON_PRETTY_PRINT));

            if (! $zip->close()) {
                throw new RuntimeException('The PCD archive could not be written.');
            }
        } finally {
            // addFile reads at close(), so the temporary copies can only go now.
            array_map('unlink', array_filter($temporary, 'is_file'));
        }

        // Read it back before anything is dropped or deleted.
        $check = new ZipArchive;
        if ($check->open($path) !== true) {
            throw new RuntimeException("The PCD archive at {$path} cannot be read back; nothing was dropped.");
        }
        foreach ([...$expected, 'data/pcd_images.json', 'manifest.json'] as $entry) {
            if ($check->locateName($entry) === false) {
                $check->close();
                throw new RuntimeException("The PCD archive at {$path} is missing {$entry}; nothing was dropped.");
            }
        }
        $check->close();

        if (! filter_var(env('PCD_ARCHIVE_KEEP_S3', false), FILTER_VALIDATE_BOOL)) {
            Storage::disk('s3')->delete(array_values(array_filter(array_unique($archivedPaths))));
        }

        return $path;
    }
};
