<?php

namespace App\Services;

use App\Models\PcdImage;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Throwable;
use ZipArchive;

/**
 * Imports an admin-supplied, already-labelled YOLO zip (images/ + labels/ with
 * train and val) as verified PcdImage/PcdAnnotation rows, so the images count
 * towards retraining exactly like ones verified on the annotation page.
 * Images without a valid label are skipped and reported, not imported.
 */
class PcdDatasetImportService
{
    public const MAX_IMAGES = 200;

    private const MAX_CLASS_ID = 10;

    private const IMAGE_PATTERN = '#^images/(train|val)/([^/]+\.(?:jpe?g|png))$#i';

    private const LABEL_PATTERN = '#^labels/(train|val)/([^/]+\.txt)$#i';

    // Not imported: the test split comes only from images verified in review.
    private const TEST_IMAGE_PATTERN = '#^images/test/[^/]+\.(?:jpe?g|png)$#i';

    public function __construct(private readonly PcdImageStorageService $storage) {}

    /**
     * @return array{imported: array{train: int, val: int}, ignoredTest: int, skipped: list<array{file: string, split: string, reason: string, detail: ?string}>}
     *
     * @throws RuntimeException when the zip is unreadable, has no usable layout, or is over the image cap
     */
    public function import(UploadedFile $file, User $admin): array
    {
        $zip = new ZipArchive;
        if ($zip->open($file->getRealPath()) !== true) {
            throw new RuntimeException('The uploaded file is not a readable zip archive.');
        }

        try {
            [$images, $labels, $ignoredTest] = $this->index($zip);

            if ($images === []) {
                throw new RuntimeException('No images found. Expected images/{train,val}/ and labels/{train,val}/ folders.');
            }
            if (count($images) > self::MAX_IMAGES) {
                throw new RuntimeException('Too many images ('.count($images).'); import at most '.self::MAX_IMAGES.' per zip.');
            }

            return $this->importImages($zip, $images, $labels, $ignoredTest, $file, $admin);
        } finally {
            $zip->close();
        }
    }

    /**
     * @return array{0: array<string, array{index: int, split: string, filename: string}>, 1: array<string, int>, 2: int}
     */
    private function index(ZipArchive $zip): array
    {
        $images = [];
        $labels = [];
        $ignoredTest = 0;

        for ($i = 0; $i < $zip->numFiles; $i++) {
            // PowerShell's Compress-Archive writes backslash separators.
            $name = str_replace('\\', '/', $zip->getNameIndex($i));

            if (str_contains($name, '..')) {
                throw new RuntimeException('The zip contains an unsafe path.');
            }

            if (preg_match(self::IMAGE_PATTERN, $name, $m)) {
                $split = strtolower($m[1]);
                $images[$split.'/'.pathinfo($m[2], PATHINFO_FILENAME)] = ['index' => $i, 'split' => $split, 'filename' => $m[2]];
            } elseif (preg_match(self::LABEL_PATTERN, $name, $m)) {
                $labels[strtolower($m[1]).'/'.pathinfo($m[2], PATHINFO_FILENAME)] = $i;
            } elseif (preg_match(self::TEST_IMAGE_PATTERN, $name)) {
                $ignoredTest++;
            }
        }

        ksort($images);

        return [$images, $labels, $ignoredTest];
    }

    private function importImages(ZipArchive $zip, array $images, array $labels, int $ignoredTest, UploadedFile $file, User $admin): array
    {
        // Same folder name groups the batch on the annotation page; it is also
        // the duplicate key, so re-uploading the same zip imports nothing twice.
        $folder = mb_substr(pathinfo($file->getClientOriginalName(), PATHINFO_FILENAME), 0, 255);
        $existing = PcdImage::where('upload_folder', $folder)->get(['original_filename', 'split'])
            ->mapWithKeys(fn (PcdImage $image) => [$image->split.'/'.$image->original_filename => true])
            ->all();

        $imported = ['train' => 0, 'val' => 0];
        $skipped = [];

        // 200 images x (decode + three s3 writes) can outlast the dev server's 300 s.
        @set_time_limit(0);

        foreach ($images as $key => $image) {
            $skip = function (string $reason, ?string $detail = null) use (&$skipped, $image): void {
                $skipped[] = ['file' => $image['filename'], 'split' => $image['split'], 'reason' => $reason, 'detail' => $detail];
            };

            $duplicateKey = $image['split'].'/'.$image['filename'];

            if (isset($existing[$duplicateKey])) {
                $skip('duplicate');

                continue;
            }

            if (! isset($labels[$key])) {
                $skip('no_label');

                continue;
            }

            ['boxes' => $boxes, 'error' => $error] = $this->parseLabel((string) $zip->getFromIndex($labels[$key]));
            if ($error !== null) {
                $skip('invalid_label', $error);

                continue;
            }
            if ($boxes === []) {
                $skip('no_label');

                continue;
            }

            $contents = $zip->getFromIndex($image['index']);
            if ($contents === false) {
                $skip('unreadable');

                continue;
            }

            try {
                $stored = $this->storage->storeFromBytes($contents, $image['filename']);
            } catch (Throwable) {
                $skip('unreadable');

                continue;
            }

            try {
                DB::transaction(function () use ($image, $stored, $boxes, $folder, $admin): void {
                    $pcdImage = PcdImage::create([
                        'original_filename' => $image['filename'],
                        'upload_folder' => $folder,
                        'storage_path' => $stored['storagePath'],
                        'display_path' => $stored['displayPath'],
                        'thumbnail_path' => $stored['thumbnailPath'],
                        'width' => $stored['width'],
                        'height' => $stored['height'],
                        'split' => $image['split'],
                        'uploaded_by' => $admin->user_id,
                        'source' => 'upload',
                        'verified_at' => now(),
                        'verified_by' => $admin->user_id,
                    ]);

                    foreach ($boxes as $box) {
                        $pcdImage->annotations()->create($box + ['annotator_id' => $admin->user_id]);
                    }
                });
            } catch (Throwable $e) {
                Storage::disk('s3')->delete([$stored['storagePath'], $stored['displayPath'], $stored['thumbnailPath']]);
                Log::warning('PcdDatasetImportService: could not save imported image', [
                    'file' => $image['filename'],
                    'error' => $e->getMessage(),
                ]);
                $skip('failed');

                continue;
            }

            $existing[$duplicateKey] = true;
            $imported[$image['split']]++;
        }

        return ['imported' => $imported, 'ignoredTest' => $ignoredTest, 'skipped' => $skipped];
    }

    /**
     * Parse a YOLO label file. Same limits PcdAnnotationController::saveAnnotations
     * enforces: class id 0-10, normalised coordinates (width/height must be > 0).
     *
     * @return array{boxes: list<array<string, float|int>>, error: ?string}
     */
    private function parseLabel(string $contents): array
    {
        $boxes = [];

        foreach (preg_split('/\R/', ltrim($contents, "\xEF\xBB\xBF")) as $n => $line) {
            $line = trim($line);
            if ($line === '') {
                continue;
            }

            $lineNo = $n + 1;
            $parts = preg_split('/\s+/', $line);

            if (count($parts) !== 5) {
                return ['boxes' => [], 'error' => "line {$lineNo}: expected 5 values, found ".count($parts)];
            }

            [$class, $x, $y, $w, $h] = $parts;

            if (! ctype_digit($class) || (int) $class > self::MAX_CLASS_ID) {
                return ['boxes' => [], 'error' => "line {$lineNo}: class id must be 0-".self::MAX_CLASS_ID];
            }
            if (! is_numeric($x) || ! is_numeric($y) || ! is_numeric($w) || ! is_numeric($h)) {
                return ['boxes' => [], 'error' => "line {$lineNo}: coordinates must be numbers"];
            }

            [$x, $y, $w, $h] = [(float) $x, (float) $y, (float) $w, (float) $h];

            if ($x < 0 || $x > 1 || $y < 0 || $y > 1 || $w <= 0 || $w > 1 || $h <= 0 || $h > 1) {
                return ['boxes' => [], 'error' => "line {$lineNo}: coordinates must be between 0 and 1"];
            }

            $boxes[] = [
                'class_id' => (int) $class,
                'x_center' => $x,
                'y_center' => $y,
                'width' => $w,
                'height' => $h,
            ];
        }

        return ['boxes' => $boxes, 'error' => null];
    }
}
