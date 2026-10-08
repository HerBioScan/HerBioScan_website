<?php

namespace App\Services;

use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use ZipArchive;

/**
 * The admin-uploaded, already-labelled YOLO dataset (images/ + labels/ with
 * train/val/test) that every PCD retrain run is trained on in addition to the
 * verified review images. Kept as one zip on the s3 disk plus a small JSON
 * sidecar — there is only ever one, so no table.
 */
class PcdBaseDatasetService
{
    private const DISK = 's3';
    private const ZIP = 'pcd-base-dataset/base.zip';
    private const META = 'pcd-base-dataset/meta.json';
    // The base dataset has no annotated test set, so only train/ and val/ are
    // read from it (any test/ folder in the zip is ignored). The test split
    // comes solely from verified review images.
    private const SPLITS = ['train', 'val'];
    private const IMAGE_PATTERN = '#^images/(train|val)/([^/]+\.(?:jpe?g|png))$#i';
    private const LABEL_PATTERN = '#^labels/(train|val)/([^/]+\.txt)$#i';

    /** @return array{filename: string, uploaded_at: string, counts: array{train: int, val: int}}|null */
    public function meta(): ?array
    {
        $disk = Storage::disk(self::DISK);

        return $disk->exists(self::META) ? json_decode($disk->get(self::META), true) : null;
    }

    /** @return array{train: int, val: int, test: int} */
    public function counts(): array
    {
        return ($this->meta()['counts'] ?? []) + ['train' => 0, 'val' => 0, 'test' => 0];
    }

    /**
     * Validate and replace the stored base dataset.
     *
     * @throws RuntimeException when the zip is unreadable or isn't a YOLO images/+labels/ layout
     */
    public function store(UploadedFile $file): array
    {
        $zip = new ZipArchive;
        if ($zip->open($file->getRealPath()) !== true) {
            throw new RuntimeException('The uploaded file is not a readable zip archive.');
        }

        $counts = array_fill_keys(self::SPLITS, 0);
        $images = [];
        $labels = [];

        for ($i = 0; $i < $zip->numFiles; $i++) {
            $name = $zip->getNameIndex($i);

            if (str_contains($name, '..')) {
                $zip->close();
                throw new RuntimeException('The zip contains an unsafe path.');
            }

            if (preg_match(self::IMAGE_PATTERN, $name, $m)) {
                $counts[strtolower($m[1])]++;
                $images[strtolower($m[1]).'/'.pathinfo($m[2], PATHINFO_FILENAME)] = true;
            } elseif (preg_match(self::LABEL_PATTERN, $name, $m)) {
                $labels[strtolower($m[1]).'/'.pathinfo($m[2], PATHINFO_FILENAME)] = true;
            }
        }
        $zip->close();

        if (array_sum($counts) === 0) {
            throw new RuntimeException('No images found. Expected images/{train,val}/ and labels/{train,val}/ folders.');
        }

        $unlabelled = count(array_diff_key($images, $labels));
        if ($unlabelled > 0) {
            throw new RuntimeException("{$unlabelled} image(s) have no matching label file in labels/.");
        }

        $disk = Storage::disk(self::DISK);
        $disk->putFileAs(dirname(self::ZIP), $file, basename(self::ZIP));

        $meta = [
            'filename' => $file->getClientOriginalName(),
            'uploaded_at' => now()->toIso8601String(),
            'counts' => $counts,
        ];
        $disk->put(self::META, json_encode($meta));

        return $meta;
    }

    public function delete(): void
    {
        Storage::disk(self::DISK)->delete([self::ZIP, self::META]);
    }

    /**
     * Copy the base dataset's images and labels into a retrain zip. Entries
     * are renamed with a `base_` prefix so they can't collide with the
     * `{image_id}.ext` names of verified review images.
     */
    public function copyInto(ZipArchive $target): void
    {
        $stream = Storage::disk(self::DISK)->readStream(self::ZIP);
        if (!$stream) {
            return;
        }

        $tmp = tempnam(sys_get_temp_dir(), 'pcd-base-');
        file_put_contents($tmp, $stream);
        fclose($stream);

        $source = new ZipArchive;
        $source->open($tmp);

        // ponytail: each file is held in memory until $target->close(), same as
        // the verified images; stream to a temp dir if base sets outgrow RAM.
        for ($i = 0; $i < $source->numFiles; $i++) {
            $name = $source->getNameIndex($i);

            if (preg_match(self::IMAGE_PATTERN, $name, $m)) {
                $target->addFromString('images/'.strtolower($m[1]).'/base_'.$m[2], $source->getFromIndex($i));
            } elseif (preg_match(self::LABEL_PATTERN, $name, $m)) {
                $target->addFromString('labels/'.strtolower($m[1]).'/base_'.$m[2], $source->getFromIndex($i));
            }
        }

        $source->close();
        @unlink($tmp);
    }
}
