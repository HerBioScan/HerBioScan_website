<?php

namespace App\Console\Commands;

use App\Models\ExtractJob;
use App\Models\ExtractJobImage;
use App\Models\HerbariumSheets;
use App\Models\Institutions;
use App\Services\PlantSpeciesResolutionService;
use Carbon\Carbon;
use Carbon\CarbonInterface;
use Illuminate\Console\Command;

/**
 * Ties the images uploaded for the paper figure to their GBIF records. The pipeline takes a sheet's
 * species and place from OCR; the figure needs the specimen's real record instead. Each uploaded
 * image is matched to a row of the figure's sheet list (docs/paper-figure/panel_*_sheets.csv) by the
 * barcode in its filename, and that row's values are written to the image's sheet, replacing
 * whatever OCR put there (the sheet is created when the image has none yet).
 *
 * Safe to run again: a sheet that already has every value is reported "unchanged" and not touched.
 */
class LinkFigureSheets extends Command
{
    protected $signature = 'figure:link-sheets
        {csv : Sheet list CSV (barcode, gbif_id, species, country, region, locality, year, collector, latitude, longitude, coordinates_approximate)}
        {job? : external_job_id of one job; every job when left out}
        {--dry-run : Report what would change without writing}';

    protected $description = 'Set the species, place and GBIF id of uploaded sheet images from the figure sheet list, matched by barcode in the filename';

    private const INSTITUTION = 'Harvard University Herbaria (A)';

    private const REQUIRED = ['barcode', 'species'];

    public function handle(PlantSpeciesResolutionService $species): int
    {
        $rows = $this->readCsv((string) $this->argument('csv'));
        if ($rows === null) {
            return self::FAILURE;
        }

        $jobId = $this->argument('job');
        // artisan command run by the operator: there is no signed-in user whose ownership could be checked
        // nosemgrep: semgrep.extractjob-lookup-without-ownership-check
        if ($jobId !== null && ! ExtractJob::where('external_job_id', $jobId)->exists()) {
            $this->error("No job with external id {$jobId}.");

            return self::FAILURE;
        }

        $images = ExtractJobImage::query()
            ->when($jobId !== null, fn ($query) => $query->whereHas('job', fn ($job) => $job->where('external_job_id', $jobId)))
            ->orderBy('image_id')
            ->get();

        $harvard = Institutions::where('institution_name', 'Harvard University')->value('institution_id');
        $dryRun = (bool) $this->option('dry-run');
        $report = [];
        $unmatched = [];
        $linked = [];

        foreach ($images as $image) {
            $barcode = $this->barcodeOf($image->original_filename);
            $row = $barcode !== null ? ($rows[$barcode] ?? null) : null;
            if ($row === null) {
                $unmatched[] = $image->original_filename;

                continue;
            }
            $linked[$barcode] = true;

            $plant = $species->resolveOrCreate($row['species']);
            if ($plant === null) {
                $report[] = [$image->original_filename, '-', 'FAILED', $row['species'], 'not a recognised name'];

                continue;
            }

            [$sheet, $state, $changed] = $this->link($image, $row, $plant->plant_id, $plant->scientific_name, $harvard, $dryRun);
            $report[] = [$image->original_filename, $sheet?->sheet_id ?? '-', $state, $row['species'], $this->describe($state, $changed)];
        }

        $this->table(['Image', 'Sheet', 'Result', 'Species', 'Changed'], $report);

        $counts = array_count_values(array_column($report, 2));
        $this->info(sprintf(
            '%d image(s) matched: %d created, %d updated, %d unchanged, %d failed%s.',
            count($report), $counts['created'] ?? 0, $counts['updated'] ?? 0, $counts['unchanged'] ?? 0, $counts['FAILED'] ?? 0,
            $dryRun ? ' (dry run, nothing written)' : '',
        ));

        if ($unmatched !== []) {
            $this->warn(count($unmatched).' image(s) have no row in the sheet list: '.implode(', ', array_slice($unmatched, 0, 20)).(count($unmatched) > 20 ? ', ...' : ''));
        }
        if ($jobId !== null) {
            $missing = array_diff(array_keys($rows), array_keys($linked));
            if ($missing !== []) {
                $this->line(count($missing).' sheet(s) of the list are not in this job yet: '.implode(', ', array_slice($missing, 0, 20)).(count($missing) > 20 ? ', ...' : ''));
            }
        }

        return $counts['FAILED'] ?? 0 ? self::FAILURE : self::SUCCESS;
    }

    /** The Changed column: how many fields, or which ones with -v. */
    private function describe(string $state, array $changed): string
    {
        if ($state === 'unchanged') {
            return '';
        }

        return $this->output->isVerbose() ? implode(', ', $changed) : count($changed).' fields';
    }

    /** @return array{0: ?HerbariumSheets, 1: string, 2: string[]} the sheet, created|updated|unchanged, and the fields that differ */
    private function link(ExtractJobImage $image, array $row, int $plantId, string $scientificName, ?int $institutionId, bool $dryRun): array
    {
        $year = $row['year'] !== '' ? (int) $row['year'] : null;
        $wanted = [
            'plant_id' => $plantId,
            'scientific_name' => $scientificName,
            'identified_as' => $row['species'],
            'family_name' => 'Dipterocarpaceae',
            'genus' => strtok($row['species'], ' '),
            'collector_name' => $this->nullable($row['collector']),
            'locality' => $this->nullable($row['locality']),
            'country' => $this->nullable($row['country']),
            'region' => $this->nullable($row['region']),
            'latitude' => $this->number($row['latitude']),
            'longitude' => $this->number($row['longitude']),
            'coordinates_approximate' => in_array(strtolower($row['coordinates_approximate']), ['1', 'true', 'yes'], true),
            'gbif_id' => $this->nullable($row['gbif_id']),
            'institution_id' => $institutionId,
            'institution_name' => self::INSTITUTION,
            'collection_date' => $year !== null ? Carbon::create($year, 1, 1)->startOfDay() : null,
            'collection_date_precision' => $year !== null ? 'year' : null,
        ];

        $sheet = HerbariumSheets::firstOrNew(['source_image_id' => $image->image_id]);
        $existed = $sheet->exists;
        $changed = $wantedChanges = array_filter($wanted, fn ($value, $field) => ! $this->same($sheet->getAttribute($field), $value), ARRAY_FILTER_USE_BOTH);

        // a new sheet also needs the images the other pages show
        if (! $existed) {
            $changed += [
                'sheet_thumbnail_path' => $image->thumbnail_path,
                'sheet_image_path' => $image->corrected_path ?? $image->thumbnail_path,
                'sheet_original_path' => $image->corrected_path ?? $image->thumbnail_path,
                'sheet_uncorrected_path' => $image->stored_path,
            ];
        }

        if ($changed === []) {
            return [$sheet, 'unchanged', []];
        }

        if (! $dryRun) {
            $sheet->forceFill($changed + ['modified_date' => now()])->save();
        }

        return [$existed || $dryRun ? $sheet : $sheet->refresh(), $existed ? 'updated' : 'created', array_keys($wantedChanges)];
    }

    /** True when the stored value already is the wanted one (numbers to 6 decimals, dates to the day). */
    private function same(mixed $stored, mixed $wanted): bool
    {
        return match (true) {
            $stored instanceof CarbonInterface || $wanted instanceof CarbonInterface => $stored instanceof CarbonInterface && $wanted instanceof CarbonInterface && $stored->isSameDay($wanted),
            is_float($wanted) => is_numeric($stored) && abs((float) $stored - $wanted) < 1e-6,
            is_bool($wanted) => (bool) $stored === $wanted,
            default => $stored === $wanted || ($wanted !== null && (string) $stored === (string) $wanted),
        };
    }

    /** The 8-digit Harvard barcode in a file name ("02566326.jpg", "A_02566326.JPG"), or null. */
    private function barcodeOf(?string $filename): ?string
    {
        return preg_match('/(?<!\d)(\d{8})(?!\d)/', (string) $filename, $match) ? $match[1] : null;
    }

    /** @return array<string, array<string, string>>|null rows keyed by 8-digit barcode, null after an error message */
    private function readCsv(string $path): ?array
    {
        if (! is_file($path)) {
            $this->error("CSV not found: {$path}");

            return null;
        }

        $handle = fopen($path, 'r');
        $header = fgetcsv($handle);
        $header = $header === false ? [] : array_map(fn ($name) => strtolower(trim(preg_replace('/^\xEF\xBB\xBF/', '', (string) $name))), $header);
        $missing = array_diff(self::REQUIRED, $header);
        if ($missing !== []) {
            fclose($handle);
            $this->error('CSV is missing column(s): '.implode(', ', $missing));

            return null;
        }

        $columns = ['barcode', 'gbif_id', 'species', 'country', 'region', 'locality', 'year', 'collector', 'latitude', 'longitude', 'coordinates_approximate'];
        $rows = [];
        while (($line = fgetcsv($handle)) !== false) {
            if ($line === [null]) {
                continue;
            }
            $named = array_combine($header, array_pad($line, count($header), ''));
            // a spreadsheet may have dropped the leading zeros of a barcode
            $barcode = str_pad(trim((string) ($named['barcode'] ?? '')), 8, '0', STR_PAD_LEFT);
            $rows[$barcode] = array_map(fn ($column) => trim((string) ($named[$column] ?? '')), array_combine($columns, $columns));
            $rows[$barcode]['barcode'] = $barcode;
        }
        fclose($handle);

        return $rows;
    }

    private function nullable(string $value): ?string
    {
        return $value === '' ? null : $value;
    }

    private function number(string $value): ?float
    {
        return is_numeric($value) ? (float) $value : null;
    }
}
