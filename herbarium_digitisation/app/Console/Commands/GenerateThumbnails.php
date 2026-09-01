<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Intervention\Image\ImageManager;
use Intervention\Image\Drivers\Gd\Driver;

class GenerateThumbnails extends Command
{
    protected $signature = 'herbarium:generate-thumbnails
                            {--width=1200 : Max width in pixels}
                            {--quality=85 : JPEG quality (1-100)}
                            {--force : Overwrite existing thumbnails}';

    protected $description = 'Generate compressed thumbnails for herbarium sheets and field photos on SeaweedFS, and record thumbnail paths on their DB rows';

    private const TARGETS = [
        [
            'label' => 'herbarium sheets',
            'table' => 'herbarium_sheets',
            'originalColumn' => 'sheet_original_path',
            'thumbnailColumn' => 'sheet_thumbnail_path',
            'originalsPath' => 'herbarium-sheets/originals',
            'thumbnailsPath' => 'herbarium-sheets/thumbnails',
        ],
        [
            'label' => 'field photos',
            'table' => 'field_photos',
            'originalColumn' => 'photo_original_path',
            'thumbnailColumn' => 'photo_thumbnail_path',
            'originalsPath' => 'field-photos/originals',
            'thumbnailsPath' => 'field-photos/thumbnails',
        ],
    ];

    public function handle(): int
    {
        $manager = new ImageManager(new Driver());
        $maxWidth = (int) $this->option('width');
        $quality = (int) $this->option('quality');
        $force = (bool) $this->option('force');

        $exitCode = self::SUCCESS;

        foreach (self::TARGETS as $target) {
            if ($this->processTarget($target, $manager, $maxWidth, $quality, $force) !== self::SUCCESS) {
                $exitCode = self::FAILURE;
            }
        }

        return $exitCode;
    }

    private function processTarget(array $target, ImageManager $manager, int $maxWidth, int $quality, bool $force): int
    {
        $files = Storage::disk('s3')->files($target['originalsPath']);

        if (empty($files)) {
            $this->warn("No files found in s3://{$target['originalsPath']} — skipping {$target['label']}.");
            return self::SUCCESS;
        }

        $this->info("Processing {$target['label']}: " . count($files) . " files (max width: {$maxWidth}px, quality: {$quality}%)");

        $bar = $this->output->createProgressBar(count($files));
        $bar->start();

        $generated = 0;
        $skipped = 0;
        $linked = 0;
        $errors = 0;

        foreach ($files as $file) {
            $thumbnailFile = $target['thumbnailsPath'] . '/' . basename($file);

            try {
                $needsGeneration = $force || !Storage::disk('s3')->exists($thumbnailFile);

                if ($needsGeneration) {
                    $image = $manager->read(Storage::disk('s3')->get($file));

                    // Only downscale, never upscale
                    if ($image->width() > $maxWidth) {
                        $image->scaleDown(width: $maxWidth);
                    }

                    Storage::disk('s3')->put($thumbnailFile, $image->toJpeg($quality)->toString());
                    $generated++;
                } else {
                    $skipped++;
                }

                $linked += DB::table($target['table'])
                    ->where($target['originalColumn'], $file)
                    ->update([$target['thumbnailColumn'] => $thumbnailFile]);
            } catch (\Throwable $e) {
                $this->newLine();
                $this->warn("  Failed: {$file} — {$e->getMessage()}");
                $errors++;
            }

            $bar->advance();
        }

        $bar->finish();
        $this->newLine(2);

        $this->info("{$target['label']} done. Generated: {$generated}, skipped (already exist): {$skipped}, DB rows linked: {$linked}, errors: {$errors}");

        return $errors > 0 ? self::FAILURE : self::SUCCESS;
    }
}
