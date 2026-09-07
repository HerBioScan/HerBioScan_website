<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\File;
use Intervention\Image\ImageManager;
use Intervention\Image\Drivers\Gd\Driver;

class GenerateSampleThumbnails extends Command
{
    protected $signature = 'sample:generate-thumbnails
                            {--width=400 : Max width in pixels}
                            {--quality=80 : JPEG quality (1-100)}
                            {--force : Overwrite existing thumbnails}';

    protected $description = 'Generate compressed thumbnails for the reference images in public/sample, used by the identification page result cards';

    public function handle(): int
    {
        $manager = new ImageManager(new Driver());
        $maxWidth = (int) $this->option('width');
        $quality = (int) $this->option('quality');
        $force = (bool) $this->option('force');

        $sourceRoot = public_path('sample');
        $destRoot = public_path('sample_thumbnails');

        if (! File::isDirectory($sourceRoot)) {
            $this->error("Source directory not found: {$sourceRoot}");
            return self::FAILURE;
        }

        $files = collect(File::allFiles($sourceRoot))
            ->filter(fn ($f) => in_array(strtolower($f->getExtension()), ['jpg', 'jpeg', 'png']));

        if ($files->isEmpty()) {
            $this->warn("No images found in {$sourceRoot}.");
            return self::SUCCESS;
        }

        $this->info('Processing ' . $files->count() . " sample images (max width: {$maxWidth}px, quality: {$quality}%)");

        $bar = $this->output->createProgressBar($files->count());
        $bar->start();

        $generated = 0;
        $skipped = 0;
        $errors = 0;

        foreach ($files as $file) {
            $relativePath = $file->getRelativePathname();
            $destPath = $destRoot . DIRECTORY_SEPARATOR . $relativePath;

            try {
                if (! $force && File::exists($destPath)) {
                    $skipped++;
                    $bar->advance();
                    continue;
                }

                File::ensureDirectoryExists(dirname($destPath));

                $image = $manager->read($file->getPathname());

                if ($image->width() > $maxWidth) {
                    $image->scaleDown(width: $maxWidth);
                }

                File::put($destPath, (string) $image->toJpeg($quality));
                $generated++;
            } catch (\Throwable $e) {
                $this->newLine();
                $this->warn("  Failed: {$relativePath} - {$e->getMessage()}");
                $errors++;
            }

            $bar->advance();
        }

        $bar->finish();
        $this->newLine(2);

        $this->info("Done. Generated: {$generated}, skipped (already exist): {$skipped}, errors: {$errors}");

        return $errors > 0 ? self::FAILURE : self::SUCCESS;
    }
}
