<?php

namespace Database\Seeders\Concerns;

/**
 * Resolves a GBIF-sourced original_url to the bucket-relative path of the file
 * an earlier download pass already placed under herbarium-sheets/originals or
 * field-photos/originals, using app/Console/util/seeder_image_mapping.csv.
 */
trait MapsBucketImages
{
    private static ?array $bucketImageMap = null;

    protected function bucketOriginalPath(string $type, ?string $originalUrl): ?string
    {
        if (!$originalUrl) {
            return null;
        }

        $map = self::$bucketImageMap ??= $this->loadBucketImageMap();
        $filename = $map[$type][$originalUrl] ?? null;

        if (!$filename) {
            return null;
        }

        $dir = $type === 'sheet' ? 'herbarium-sheets/originals' : 'field-photos/originals';

        return "{$dir}/{$filename}";
    }

    private function loadBucketImageMap(): array
    {
        $csvPath = base_path('app/Console/util/seeder_image_mapping.csv');
        $map = ['sheet' => [], 'photo' => []];

        if (!file_exists($csvPath)) {
            return $map;
        }

        $handle = fopen($csvPath, 'r');
        $header = fgetcsv($handle);

        while (($row = fgetcsv($handle)) !== false) {
            $record = array_combine($header, $row);
            $map[$record['type']][$record['original_url']] = $record['bucket_filename'];
        }

        fclose($handle);

        return $map;
    }
}
