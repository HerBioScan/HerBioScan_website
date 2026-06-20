<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\Storage;
use Intervention\Image\ImageManager;
use Intervention\Image\Drivers\Gd\Driver;

class GenerateThumbnails extends Command
{
    protected $signature = 'herbarium:generate-thumbnails
                            {--width=1200 : Max width in pixels}
                            {--quality=85 : JPEG quality (1-100)}
                            {--force : Overwrite existing thumbnails}';

    protected $description = 'Generate compressed thumbnails from herbarium sheet originals';

    public function handle(): int
    {
        $originalsPath = 'herbarium-sheets/originals';
        $thumbnailsPath = 'herbarium-sheets/thumbnails';

        $files = Storage::disk('public')->files($originalsPath);

        if (empty($files)) {
            $this->error("No files found in storage/app/public/{$originalsPath}");
            return 1;
        }

        // Ensure thumbnails directory exists
        Storage::disk('public')->makeDirectory($thumbnailsPath);

        $manager = new ImageManager(new Driver());
        $maxWidth = (int) $this->option('width');
        $quality = (int) $this->option('quality');
        $force = $this->option('force');

        $this->info("Processing " . count($files) . " files (max width: {$maxWidth}px, quality: {$quality}%)");
        $this->newLine();

        $bar = $this->output->createProgressBar(count($files));
        $bar->start();

        $skipped = 0;
        $processed = 0;
        $errors = 0;

        foreach ($files as $file) {
            $filename = basename($file);
            $thumbnailFile = "{$thumbnailsPath}/{$filename}";

            if (!$force && Storage::disk('public')->exists($thumbnailFile)) {
                $skipped++;
                $bar->advance();
                continue;
            }

            try {
                $sourcePath = Storage::disk('public')->path($file);
                $image = $manager->read($sourcePath);

                // Only downscale, never upscale
                if ($image->width() > $maxWidth) {
                    $image->scaleDown(width: $maxWidth);
                }

                $outputPath = Storage::disk('public')->path($thumbnailFile);
                $image->toJpeg($quality)->save($outputPath);

                $processed++;
            } catch (\Throwable $e) {
                $this->newLine();
                $this->warn("  Failed: {$filename} — {$e->getMessage()}");
                $errors++;
            }

            $bar->advance();
        }

        $bar->finish();
        $this->newLine(2);

        $this->info("Done. Processed: {$processed}, Skipped (already exist): {$skipped}, Errors: {$errors}");

        if ($processed > 0) {
            $this->newLine();
            $this->info("Thumbnails saved to: storage/app/public/{$thumbnailsPath}");
            $this->info("Accessible at: /storage/{$thumbnailsPath}/<filename>");
        }

        return 0;
    }
}