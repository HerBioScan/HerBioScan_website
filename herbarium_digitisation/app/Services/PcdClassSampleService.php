<?php

namespace App\Services;

use App\Http\Controllers\DigitisationController;
use App\Models\PcdAnnotation;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Intervention\Image\Drivers\Gd\Driver;
use Intervention\Image\ImageManager;

/**
 * One sample image per PCD class for the annotation guide. A hand-picked
 * public/images/pcd-classes/<class_name>.jpg wins; otherwise a crop of a box
 * from a verified annotation, cached on s3 so it is only cut once per class.
 */
class PcdClassSampleService
{
    private const CURATED_DIR = 'images/pcd-classes';

    private const CACHE_DIR = 'pcd-images/class-samples';

    // Skip specks: a box covering less than this fraction of its image is a poor exemplar.
    private const MIN_BOX_AREA = 0.003;

    private const SAMPLE_WIDTH = 400;

    /**
     * @return list<array{classId: int, url: string|null}>
     */
    public function samples(): array
    {
        $samples = [];
        $storageUp = true;

        foreach (DigitisationController::PLANT_CLASSES as $classId => $name) {
            $url = $this->curatedUrl($name);

            // Samples are optional: if s3 is unreachable, stop trying it (one timeout, not
            // eleven) and return what we have instead of failing the whole guide.
            if ($url === null && $storageUp) {
                try {
                    $url = $this->derivedUrl($classId);
                } catch (\Throwable $e) {
                    $storageUp = false;
                    Log::warning('PcdClassSampleService: storage unavailable, skipping derived samples', [
                        'error' => $e->getMessage(),
                    ]);
                }
            }

            $samples[] = ['classId' => $classId, 'url' => $url];
        }

        return $samples;
    }

    private function curatedUrl(string $name): ?string
    {
        $relative = self::CURATED_DIR."/{$name}.jpg";

        return is_file(public_path($relative)) ? asset($relative) : null;
    }

    private function derivedUrl(int $classId): ?string
    {
        $disk = Storage::disk('s3');
        $path = self::CACHE_DIR."/{$classId}.jpg";

        if (! $disk->exists($path)) {
            // ponytail: cached forever; delete pcd-images/class-samples/ on s3 to re-pick samples.
            $jpeg = $this->cropSample($classId);

            if ($jpeg === null) {
                return null;
            }

            $disk->put($path, $jpeg);
        }

        return $disk->temporaryUrl($path, now()->addMinutes(15));
    }

    private function cropSample(int $classId): ?string
    {
        $candidates = PcdAnnotation::query()
            ->with('image')
            ->where('class_id', $classId)
            ->whereRaw('pcd_annotations.width * pcd_annotations.height >= ?', [self::MIN_BOX_AREA])
            ->whereHas('image', fn ($query) => $query->whereNotNull('verified_at'))
            ->inRandomOrder()
            ->limit(5)
            ->get();

        foreach ($candidates as $annotation) {
            $jpeg = $this->crop($annotation);

            if ($jpeg !== null) {
                return $jpeg;
            }
        }

        return null;
    }

    private function crop(PcdAnnotation $annotation): ?string
    {
        $image = $annotation->image;
        $path = $image->display_path ?? $image->storage_path;

        // GD decodes the full raster; same scoped memory bump as PcdImageStorageService.
        $previousLimit = ini_get('memory_limit');
        ini_set('memory_limit', '1024M');

        try {
            $contents = Storage::disk('s3')->get($path);

            if ($contents === null) {
                return null;
            }

            $decoded = (new ImageManager(new Driver))->read($contents);
            $imageWidth = $decoded->width();
            $imageHeight = $decoded->height();

            // Boxes are normalised YOLO centre-xywh, so they hold for the downscaled display copy.
            $x = max(0, (int) floor(((float) $annotation->x_center - (float) $annotation->width / 2) * $imageWidth));
            $y = max(0, (int) floor(((float) $annotation->y_center - (float) $annotation->height / 2) * $imageHeight));
            $width = min($imageWidth - $x, (int) ceil((float) $annotation->width * $imageWidth));
            $height = min($imageHeight - $y, (int) ceil((float) $annotation->height * $imageHeight));

            if ($width < 1 || $height < 1) {
                return null;
            }

            return $decoded->crop($width, $height, $x, $y)
                ->scaleDown(width: self::SAMPLE_WIDTH)
                ->toJpeg(quality: 85)
                ->toString();
        } catch (\Throwable $e) {
            Log::warning('PcdClassSampleService: could not crop sample', [
                'annotation_id' => $annotation->annotation_id,
                'error' => $e->getMessage(),
            ]);

            return null;
        } finally {
            ini_set('memory_limit', $previousLimit);
        }
    }
}
