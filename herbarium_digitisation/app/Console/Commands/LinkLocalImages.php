<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

class LinkLocalImages extends Command
{
    protected $signature = 'herbarium:link-local-images';

    protected $description = 'Populate sheet_original_path and sheet_thumbnail_path from locally stored files';

    public function handle(): int
    {
        $urlToFilename = $this->buildUrlToFilenameMap();

        $sheets = DB::table('herbarium_sheets')
            ->whereNotNull('sheet_image_path')
            ->select('sheet_id', 'sheet_image_path')
            ->get();

        $linked = 0;
        $missing = 0;

        foreach ($sheets as $sheet) {
            $filename = basename($sheet->sheet_image_path);

            // Redirect-style URLs (e.g. Harvard) have no filename in the path
            if (!str_contains($filename, '.')) {
                $filename = $urlToFilename[$sheet->sheet_image_path] ?? null;
                if (!$filename) {
                    $missing++;
                    continue;
                }
            }

            $originalPath  = 'herbarium-sheets/originals/' . $filename;
            $thumbnailPath = 'herbarium-sheets/thumbnails/' . $filename;

            $hasOriginal  = file_exists(public_path('storage/' . $originalPath));
            $hasThumbnail = file_exists(public_path('storage/' . $thumbnailPath));

            if (!$hasOriginal && !$hasThumbnail) {
                $missing++;
                continue;
            }

            DB::table('herbarium_sheets')
                ->where('sheet_id', $sheet->sheet_id)
                ->update([
                    'sheet_original_path'  => $hasOriginal  ? $originalPath  : null,
                    'sheet_thumbnail_path' => $hasThumbnail ? $thumbnailPath : null,
                ]);

            $linked++;
        }

        $this->info("Linked: {$linked}, No local file found: {$missing}");

        return 0;
    }

    private function buildUrlToFilenameMap(): array
    {
        // Path is a bit finicky, if this doesnt work try ../util/image_mapping.csv
        $csvPath = base_path('app/Console/util/image_mapping.csv');
        if (!file_exists($csvPath)) {
            return [];
        }

        $map    = [];
        $handle = fopen($csvPath, 'r');
        fgetcsv($handle); // skip header row

        while (($row = fgetcsv($handle)) !== false) {
            [$sheetId, $originalUrl, $finalUrl, $filename] = array_pad($row, 4, null);
            if ($originalUrl && $filename) {
                $map[trim($originalUrl)] = trim($filename);
            }
        }

        fclose($handle);
        return $map;
    }
}