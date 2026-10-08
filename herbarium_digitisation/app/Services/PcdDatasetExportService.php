<?php

namespace App\Services;

use App\Models\PcdAnnotation;
use App\Models\PcdImage;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;
use ZipArchive;

/**
 * Builds the YOLO-format images/+labels/ dataset zip from annotated
 * PcdImage/PcdAnnotation rows. Extracted from
 * PcdAnnotationController::export() so both the existing manual-download
 * endpoint and DispatchPcdRetrainJob share one implementation.
 */
class PcdDatasetExportService
{
    /**
     * @return array{path: string, summary: array{train: int, val: int, test: int}, images: array{train: int[], val: int[], test: int[]}}
     *
     * @throws RuntimeException when there is nothing annotated to export yet
     */
    public function __construct(private readonly PcdBaseDatasetService $baseDataset)
    {
    }

    /**
     * @param  bool  $includeBase  Merge the admin-uploaded base dataset in (retrain runs);
     *                             the manual download passes false to stay verified-only.
     */
    public function buildZip(bool $includeBase = true): array
    {
        $images = PcdImage::query()
            ->whereNotNull('split')
            ->whereNotNull('verified_at')
            ->has('annotations')
            ->with('annotations')
            ->get();

        $includeBase = $includeBase && $this->baseDataset->meta() !== null;

        if ($images->isEmpty() && !$includeBase) {
            throw new RuntimeException(
                'Nothing to export yet — assign a split and verify at least one annotated image first.'
            );
        }

        $tmpDir = storage_path('app/tmp');
        if (!is_dir($tmpDir)) {
            mkdir($tmpDir, 0755, true);
        }

        $zipPath = $tmpDir.'/pcd-yolo-export-'.now()->format('Ymd-His').'-'.Str::random(8).'.zip';

        $zip = new ZipArchive;
        $zip->open($zipPath, ZipArchive::CREATE | ZipArchive::OVERWRITE);

        $summary = ['train' => 0, 'val' => 0, 'test' => 0];
        $ids = ['train' => [], 'val' => [], 'test' => []];

        foreach ($images as $image) {
            $extension = pathinfo($image->storage_path, PATHINFO_EXTENSION) ?: 'jpg';
            $contents = Storage::disk('s3')->get($image->storage_path);

            if ($contents === null) {
                continue;
            }

            $zip->addFromString("images/{$image->split}/{$image->image_id}.{$extension}", $contents);

            $lines = $image->annotations->map(fn (PcdAnnotation $annotation) => sprintf(
                '%d %.6f %.6f %.6f %.6f',
                $annotation->class_id,
                $annotation->x_center,
                $annotation->y_center,
                $annotation->width,
                $annotation->height,
            ))->implode("\n");

            $zip->addFromString("labels/{$image->split}/{$image->image_id}.txt", $lines);

            if (isset($summary[$image->split])) {
                $summary[$image->split]++;
                $ids[$image->split][] = $image->image_id;
            }
        }

        if ($includeBase) {
            $this->baseDataset->copyInto($zip);
        }

        $zip->close();

        return ['path' => $zipPath, 'summary' => $summary, 'images' => $ids];
    }
}
