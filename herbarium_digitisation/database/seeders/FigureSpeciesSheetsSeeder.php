<?php

namespace Database\Seeders;

use App\Models\HerbariumSheets;
use App\Support\SheetLocation;
use Carbon\Carbon;

/**
 * Adds every GBIF sheet of the species the paper figure is about (with or without image), on top of the
 * 500 sheets HerbariumSheetsSeeder selects, so the map (Panel A) shows their whole distribution.
 * Sheets already seeded are skipped, so it can run after HerbariumSheetsSeeder. A run leaves a mark: a
 * sheet without an image (HerbariumSheetsSeeder never selects one, it requires an image) or with an
 * image from figure_sheet_images.csv; with such a sheet present nothing is inserted again.
 *
 * mock_data/herbarium_sheets.json has no image for many of these sheets. figure_sheet_images.csv holds
 * the ones found on GBIF afterwards (see its licence column). It is kept apart from the JSON because
 * HerbariumSheetsSeeder picks its 500 by "has an image". Every run gives these images to the sheets
 * that still lack them.
 */
class FigureSpeciesSheetsSeeder extends HerbariumSheetsSeeder
{
    public const SPECIES = ['Dipterocarpus oblongifolius', 'Dipterocarpus confertus'];

    public function run(): void
    {
        $sheets = array_filter(
            json_decode(file_get_contents(base_path('database/data/mock_data/herbarium_sheets.json')), true),
            fn (array $sheet) => in_array($sheet['scientific_name'], self::SPECIES, true),
        );
        $images = self::foundImages();

        $this->insertMissing($sheets, $images);
        $this->addImages($sheets, $images);
        $this->linkStoredCopies();
    }

    /** A sheet whose image URL is in seeder_image_mapping.csv uses the stored copy, as the 500 sheets do. */
    private function linkStoredCopies(): void
    {
        $sheets = HerbariumSheets::whereIn('scientific_name', self::SPECIES)
            ->whereNotNull('sheet_image_path')->whereNull('sheet_original_path')->get(['sheet_id', 'sheet_image_path']);

        foreach ($sheets as $sheet) {
            if ($path = $this->bucketOriginalPath('sheet', $sheet->sheet_image_path)) {
                $sheet->update(['sheet_original_path' => $path]);
            }
        }
    }

    /** @return array<int, string> sheet_id in the JSON => image URL */
    public static function foundImages(string $csv = 'figure_sheet_images.csv'): array
    {
        $rows = array_map('str_getcsv', file(base_path('database/data/mock_data/'.$csv), FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES));
        $header = array_shift($rows);

        return array_column(array_map(fn (array $row) => array_combine($header, $row), $rows), 'image_url', 'json_id');
    }

    private function insertMissing(array $sheets, array $images): void
    {
        $alreadySeeded = HerbariumSheets::whereIn('scientific_name', self::SPECIES)
            ->where(fn ($query) => $query->whereNull('sheet_image_path')->orWhereIn('sheet_image_path', array_values($images)))
            ->exists();
        if ($alreadySeeded) {
            $this->command?->info('Figure species: sheets already seeded.');

            return;
        }

        // a sheet with an image is the same sheet when its image URL is already stored; one without has
        // never been among the selected 500 (an image is a requirement there)
        $seeded = HerbariumSheets::query()->whereNotNull('sheet_image_path')
            ->whereIn('sheet_image_path', array_filter(array_column($sheets, 'sheet_image_path')))
            ->pluck('sheet_image_path')->flip();

        // sharing is counted over the whole file, not over these species
        $centroids = SheetLocation::datasetCentroidKeys();
        $now = now();
        $rows = array_map(
            fn (array $item) => $this->toRow($item, $now, $centroids),
            array_filter($sheets, fn (array $sheet) => ! isset($seeded[$sheet['sheet_image_path']])),
        );

        foreach (array_chunk($rows, 500) as $chunk) {
            HerbariumSheets::insert($chunk);
        }

        $this->command?->info('Figure species: '.count($rows).' more GBIF sheets of '.implode(' and ', self::SPECIES).'.');
    }

    /** One image to one sheet. The table does not keep the JSON id, so a sheet is recognised by its record. */
    private function addImages(array $sheets, array $images): void
    {
        $used = HerbariumSheets::whereIn('sheet_image_path', array_values($images))->pluck('sheet_image_path')->flip();
        $added = 0;

        foreach ($sheets as $item) {
            $url = $images[$item['sheet_id']] ?? null;
            if ($url === null || isset($used[$url])) {
                continue;
            }

            $query = HerbariumSheets::query()->whereNull('sheet_image_path')->whereNull('source_image_id');
            foreach (['scientific_name', 'collector_name', 'locality', 'habitat', 'plant_description', 'institution_id', 'latitude', 'longitude'] as $column) {
                $query->where($column, $item[$column]); // a null value matches null
            }
            $query->where('collection_date', $item['collection_date'] ? Carbon::parse($item['collection_date']) : null);

            if ($sheet = $query->orderBy('sheet_id')->first()) {
                $sheet->update(['sheet_image_path' => $url]);
                $added++;
            }
        }

        $this->command?->info("Figure species: {$added} sheets given an image.");
    }
}
