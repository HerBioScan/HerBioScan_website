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
        $sheets = DB::table('herbarium_sheets')
            ->whereNotNull('sheet_image_path')
            ->select('sheet_id', 'sheet_image_path')
            ->get();

        $linked = 0;
        $missing = 0;

        foreach ($sheets as $sheet) {
            $filename = basename($sheet->sheet_image_path);

            $originalPath  = 'herbarium-sheets/originals/' . $filename;
            $thumbnailPath = 'herbarium-sheets/thumbnails/' . $filename;

            $hasOriginal  = Storage::disk('public')->exists($originalPath);
            $hasThumbnail = Storage::disk('public')->exists($thumbnailPath);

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
}