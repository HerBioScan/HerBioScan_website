<?php

namespace App\Services;

use App\Models\ExtractJobComponent;
use App\Models\ExtractJobImage;
use Illuminate\Support\Facades\Log;

/**
 * Keeps the masked crops on the results page (Segmentation/Leaves and Segmentation/PlantComponents)
 * in step with review edits. HerbaScan writes them once, on the first run; after a reviewer reshapes
 * an outline, deletes a component or changes its class they would show the old mask, the old label
 * or a component that no longer exists.
 *
 * A crop is rebuilt the way HerbaScan builds it (exporter._save_segmentation_crops): the polygon's
 * bounding box plus 2 px, white outside the polygon, JPEG. It keeps HerbaScan's file name,
 * `<stem>__<class_name>_<x1>-<y1>-<x2>-<y2>.jpg`, because consumers link a crop to its measurement
 * by stem + bbox.
 *
 * The result depends only on the sheet's current components, so it can run any number of times.
 */
class ComponentCropService
{
    /** HerbaScan's leaf classes (segment_match._LEAF_CLASS_IDS): their crops live under Leaves. */
    private const LEAF_CLASS_IDS = [0, 1, 2];

    private const PAD = 2;

    /** Headroom on top of the decoded sheet (GD holds it as 4 bytes a pixel, plus the crops). */
    private const MEMORY_SLACK_BYTES = 256 * 1024 * 1024;

    public function __construct(
        private readonly DigitisationOutputArtifactService $artifacts,
        private readonly UploadStorageService $uploads,
    ) {}

    public function sync(ExtractJobImage $image): void
    {
        $job = $image->job;
        $stem = pathinfo((string) $image->original_filename, PATHINFO_FILENAME);
        if ($job === null || $stem === '') {
            return;
        }

        // The run folder HerbaScan wrote into, and this sheet's current crops by stem + bbox.
        $run = null;
        $existing = [];
        foreach ($job->artifacts()->get() as $artifact) {
            $path = str_replace('\\', '/', (string) $artifact->source_path);
            if ($run === null && preg_match('~^(.*?)/(?:Segmentation|Crops|Overlays|Censored)/~i', $path, $m)) {
                $run = $m[1];
            }
            if (preg_match('~/Segmentation/(?:Leaves|PlantComponents)/'.preg_quote($stem, '~').'__.+_(\d+-\d+-\d+-\d+)\.[^./]+$~i', $path, $m)) {
                $existing[$m[1]][] = $artifact;
            }
        }
        if ($run === null) {
            return; // HerbaScan saved no outputs for this job: nothing to keep in step
        }

        /** @var array<string, ExtractJobComponent> $live */
        $live = [];
        foreach ($image->components()->get() as $component) {
            $key = $this->key($component);
            if ($component->status !== 'deleted' && $key !== null && count($component->polygon ?? []) >= 3) {
                $live[$key] = $component;
            }
        }

        // Crops of components that are gone (a deleted component, or the old half of a leaf that became
        // something else) leave with them.
        foreach ($existing as $key => $artifacts) {
            if (! isset($live[$key])) {
                array_map($this->artifacts->forget(...), $artifacts);
                unset($existing[$key]);
            }
        }

        // What has to be (re)built: a crop that is missing, filed under another class, or whose
        // component a reviewer drew (source = human). Untouched model components keep HerbaScan's file.
        $build = [];
        foreach ($live as $key => $component) {
            $path = $this->sourcePath($run, $stem, $component, $key);
            $current = $existing[$key] ?? [];
            $intact = count($current) === 1
                && $current[0]->source_path === $path
                && $current[0]->isStored()
                && $component->source !== 'human';
            if (! $intact) {
                $build[$key] = [$component, $path];
            }
        }
        if ($build === []) {
            return;
        }

        $sheet = $this->openSheet($image);
        if ($sheet === null) {
            return;
        }

        try {
            foreach ($build as $key => [$component, $path]) {
                $binary = $this->crop($sheet, $component->polygon);
                if ($binary === null) {
                    continue;
                }
                $this->artifacts->storeGenerated($job, $path, $binary);
                foreach ($existing[$key] ?? [] as $old) {
                    if ($old->source_path !== $path) {
                        $this->artifacts->forget($old);
                    }
                }
            }
        } finally {
            imagedestroy($sheet);
        }
    }

    private function key(ExtractJobComponent $component): ?string
    {
        $bbox = $component->bbox_xyxy;
        if (! is_array($bbox) || count($bbox) !== 4) {
            return null;
        }

        // HerbaScan names the file with int(v), which truncates.
        return implode('-', array_map('intval', $bbox));
    }

    private function sourcePath(string $run, string $stem, ExtractJobComponent $component, string $key): string
    {
        $leaf = in_array((int) $component->class_id, self::LEAF_CLASS_IDS, true);
        $label = $component->class_name ?: ($leaf ? 'leaf' : 'cls'.$component->class_id);

        return $run.'/Segmentation/'.($leaf ? 'Leaves' : 'PlantComponents')."/{$stem}__{$label}_{$key}.jpg";
    }

    /**
     * The sheet as GD decodes it, or null when the polygons could not be cut from it: no file, or a
     * frame other than the one HerbaScan analysed (the polygons would land in the wrong place).
     */
    private function openSheet(ExtractJobImage $image): ?\GdImage
    {
        $file = $this->uploads->absolutePath((string) $image->stored_path);
        $info = is_file($file) ? @getimagesize($file) : false;
        if ($info === false || (int) $info[0] !== (int) $image->analysis_width || (int) $info[1] !== (int) $image->analysis_height) {
            Log::warning('ComponentCropService: sheet missing or not the analysed size, crops left as they are', [
                'image_id' => $image->image_id,
            ]);

            return null;
        }

        $need = $info[0] * $info[1] * 5 + self::MEMORY_SLACK_BYTES;
        $limit = $this->bytes((string) ini_get('memory_limit'));
        if ($limit !== -1 && $limit < $need) {
            @ini_set('memory_limit', (string) $need);
            $limit = $this->bytes((string) ini_get('memory_limit'));
            if ($limit !== -1 && $limit < $need) {
                Log::warning('ComponentCropService: not enough memory to decode the sheet', ['image_id' => $image->image_id, 'needed' => $need]);

                return null;
            }
        }

        $sheet = match ($info[2]) {
            IMAGETYPE_JPEG => @imagecreatefromjpeg($file),
            IMAGETYPE_PNG => @imagecreatefrompng($file),
            IMAGETYPE_WEBP => @imagecreatefromwebp($file),
            default => false,
        };

        return $sheet === false ? null : $sheet;
    }

    /**
     * @param  array<int, array{0: float|int, 1: float|int}>  $polygon
     * @return string|null JPEG bytes
     */
    private function crop(\GdImage $sheet, array $polygon): ?string
    {
        $points = array_map(fn (array $p) => [(int) $p[0], (int) $p[1]], $polygon);
        $xs = array_column($points, 0);
        $ys = array_column($points, 1);
        $x1 = max(0, min($xs) - self::PAD);
        $y1 = max(0, min($ys) - self::PAD);
        $x2 = min(imagesx($sheet), max($xs) + 1 + self::PAD);
        $y2 = min(imagesy($sheet), max($ys) + 1 + self::PAD);
        $width = $x2 - $x1;
        $height = $y2 - $y1;
        if ($width <= 0 || $height <= 0) {
            return null;
        }

        $crop = imagecreatetruecolor($width, $height);
        imagecopy($crop, $sheet, 0, 0, $x1, $y1, $width, $height);

        // White outside the polygon: paint a white sheet with the polygon in a key colour, make the key
        // transparent, and copy it over the crop.
        $mask = imagecreatetruecolor($width, $height);
        $white = imagecolorallocate($mask, 255, 255, 255);
        $key = imagecolorallocate($mask, 255, 0, 255);
        imagefill($mask, 0, 0, $white);
        $flat = [];
        foreach ($points as [$x, $y]) {
            array_push($flat, $x - $x1, $y - $y1);
        }
        imagefilledpolygon($mask, $flat, $key);
        imagecolortransparent($mask, $key);
        imagecopy($crop, $mask, 0, 0, 0, 0, $width, $height);

        ob_start();
        imagejpeg($crop, null, 95);
        $binary = (string) ob_get_clean();
        imagedestroy($mask);
        imagedestroy($crop);

        return $binary === '' ? null : $binary;
    }

    /** php.ini shorthand ("512M", "-1") to bytes; -1 is unlimited. */
    private function bytes(string $value): int
    {
        $value = trim($value);
        if ($value === '' || $value === '-1') {
            return -1;
        }
        $number = (int) $value;

        return match (strtolower(substr($value, -1))) {
            'g' => $number * 1024 ** 3,
            'm' => $number * 1024 ** 2,
            'k' => $number * 1024,
            default => $number,
        };
    }
}
