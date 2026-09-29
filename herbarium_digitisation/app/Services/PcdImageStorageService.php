<?php

namespace App\Services;

use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Intervention\Image\Drivers\Gd\Driver;
use Intervention\Image\ImageManager;

/**
 * Decode + store a PCD training image (original, display copy, thumbnail) to
 * s3. Shared by PcdAnnotationController::store() (manual upload) and
 * DigitisationDetectionReviewController::store() (imported from a
 * digitisation job) — same storage shape either way.
 */
class PcdImageStorageService
{
    private const DISPLAY_MAX_DIMENSION = 2500;

    private const THUMBNAIL_WIDTH = 400;

    /**
     * @return array{width: int, height: int, storagePath: string, displayPath: string, thumbnailPath: string}
     */
    public function storeFromBytes(string $contents, string $sourceFilename): array
    {
        // GD decodes the full raster into memory (width x height x 4 bytes);
        // a large herbarium scan can exceed the default 128M limit on its
        // own, before the display/thumbnail resizes even run. Scoped bump +
        // restore, same pattern as UploadStorageService::generateThumbnail().
        $previousLimit = ini_get('memory_limit');
        ini_set('memory_limit', '1024M');

        try {
            $manager = new ImageManager(new Driver);
            $decoded = $manager->read($contents);
            $width = $decoded->width();
            $height = $decoded->height();

            $extension = pathinfo($sourceFilename, PATHINFO_EXTENSION) ?: 'jpg';
            $storedFilename = (string) Str::uuid().'.'.$extension;

            $storagePath = 'pcd-images/originals/'.$storedFilename;
            Storage::disk('s3')->put($storagePath, $contents);

            $displayPath = 'pcd-images/display/'.$storedFilename;
            Storage::disk('s3')->put(
                $displayPath,
                $decoded->scaleDown(width: self::DISPLAY_MAX_DIMENSION, height: self::DISPLAY_MAX_DIMENSION)->toJpeg(quality: 90)->toString(),
            );

            $thumbnailPath = 'pcd-images/thumbnails/'.$storedFilename;
            Storage::disk('s3')->put(
                $thumbnailPath,
                $decoded->scaleDown(width: self::THUMBNAIL_WIDTH)->toJpeg(quality: 85)->toString(),
            );

            return [
                'width' => $width,
                'height' => $height,
                'storagePath' => $storagePath,
                'displayPath' => $displayPath,
                'thumbnailPath' => $thumbnailPath,
            ];
        } finally {
            ini_set('memory_limit', $previousLimit);
        }
    }
}
