<?php

namespace Database\Seeders;

use App\Models\ExtractJob;
use App\Models\ExtractJobImage;
use App\Models\HerbariumSheets;
use App\Models\PlantMeasurement;
use Carbon\Carbon;
use Illuminate\Database\Seeder;
use Illuminate\Support\Str;

/**
 * Populates realistic leaf-measurement demo data across many species, by
 * wiring up existing (already-seeded) herbarium sheets to a fake completed
 * digitisation job + measurements — the same shape PlantMeasurementSeeder
 * produces, just spread across enough species to make the species.tsx range
 * filter and the species-average display actually show something.
 *
 * Additive and idempotent: only ever touches herbarium_sheets rows that
 * don't already have a source_image_id, so re-running just tops up.
 */
class DemoLeafMeasurementSeeder extends Seeder
{
    private const TARGET_SHEET_COUNT = 25;
    private const MAX_SHEETS_PER_SPECIES = 3;

    public function run(): void
    {
        $alreadyLinked = HerbariumSheets::query()->whereNotNull('source_image_id')->count();
        $remaining = self::TARGET_SHEET_COUNT - $alreadyLinked;

        if ($remaining <= 0) {
            return;
        }

        $sheetsByPlantId = HerbariumSheets::query()
            ->whereNotNull('plant_id')
            ->whereNull('source_image_id')
            ->get()
            ->groupBy('plant_id')
            ->sortByDesc(fn ($sheets) => $sheets->count());

        $selectedSheets = collect();
        foreach ($sheetsByPlantId as $sheets) {
            if ($selectedSheets->count() >= $remaining) {
                break;
            }

            foreach ($sheets->take(self::MAX_SHEETS_PER_SPECIES) as $sheet) {
                $selectedSheets->push($sheet);
                if ($selectedSheets->count() >= $remaining) {
                    break;
                }
            }
        }

        $profilesByPlantId = $selectedSheets->groupBy('plant_id')->map(fn () => $this->randomSpeciesProfile());

        foreach ($selectedSheets as $sheet) {
            $profile = $profilesByPlantId[$sheet->plant_id];
            $this->seedSheet($sheet, $profile);
        }
    }

    private function randomSpeciesProfile(): array
    {
        return [
            'long' => fake()->randomFloat(1, 4, 14),
            'short' => fake()->randomFloat(1, 1.5, 6),
        ];
    }

    private function seedSheet(HerbariumSheets $sheet, array $profile): void
    {
        $job = ExtractJob::create([
            'external_job_id' => Str::uuid()->toString(),
            'job_name' => 'Demo Run ' . Carbon::now()->subDays(fake()->numberBetween(0, 60))->format('d M Y, h:i:s A'),
            'status' => 'completed',
            'iqc_status' => 'completed',
            'ocr_status' => 'completed',
            'ocr_engine' => 'tesseract',
            'ocr_progress_step' => 'results_imported',
            'progress_step' => 'completed',
            'success' => 'SUCCESS',
            'accepted_images_count' => 1,
            'rejected_images_count' => 0,
            'accepted_at' => Carbon::now()->subHours(5),
            'started_at' => Carbon::now()->subHours(4)->subMinutes(50),
            'completed_at' => Carbon::now()->subHours(4),
            'iqc_completed_at' => Carbon::now()->subHours(4)->subMinutes(40),
            'ocr_completed_at' => Carbon::now()->subHours(4)->subMinutes(5),
        ]);

        $filename = "demo_leaf_sheet_{$sheet->sheet_id}.jpg";

        $image = ExtractJobImage::create([
            'job_id' => $job->job_id,
            'original_filename' => $filename,
            'stored_path' => "digitisation/{$job->external_job_id}/{$filename}",
            'mime_type' => 'image/jpeg',
            'file_size' => fake()->numberBetween(200_000, 800_000),
            'iqc_status' => 'completed',
            'iqc_decision' => 'accepted',
            'accepted_for_submission' => true,
            'normalized_rotation' => 0,
            'ocr_status' => 'completed',
        ]);

        $sheet->update(['source_image_id' => $image->image_id]);

        $rows = $this->measurementRowsForLeaf($profile);

        foreach ($rows as $row) {
            PlantMeasurement::create($row + ['job_id' => $job->job_id]);
        }

        $job->update([
            'callback_payload' => [
                'results_data' => array_fill(0, count($rows), ['filename' => $filename]),
            ],
        ]);
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private function measurementRowsForLeaf(array $profile): array
    {
        $wholeLeaf = $this->bboxToRow(
            'leaf_1',
            'whole_leaf',
            $profile['long'] * fake()->randomFloat(2, 0.85, 1.15),
            $profile['short'] * fake()->randomFloat(2, 0.85, 1.15),
        );

        $rows = [$wholeLeaf];

        if (fake()->boolean(50)) {
            $rows[] = $this->bboxToRow(
                'leaf_1_blade',
                'blade',
                $wholeLeaf['bbox_min_long_side'] * fake()->randomFloat(2, 0.85, 0.95),
                $wholeLeaf['bbox_min_short_side'] * fake()->randomFloat(2, 0.8, 0.9),
            );

            $rows[] = $this->bboxToRow(
                'leaf_1_petiole',
                'petiole',
                $wholeLeaf['bbox_min_long_side'] * fake()->randomFloat(2, 0.15, 0.3),
                $wholeLeaf['bbox_min_short_side'] * fake()->randomFloat(2, 0.08, 0.18),
            );
        }

        return $rows;
    }

    private function bboxToRow(string $componentName, string $componentType, float $long, float $short): array
    {
        $long = round(max($long, $short + 0.1), 1);
        $short = round(min($short, $long - 0.1), 1);
        $fillFactor = fake()->randomFloat(2, 0.55, 0.75);
        $perimeterFactor = fake()->randomFloat(2, 0.8, 0.95);

        return [
            'component_name' => $componentName,
            'component_type' => $componentType,
            'perimeter' => round(2 * ($long + $short) * $perimeterFactor, 1),
            'area' => round($long * $short * $fillFactor, 1),
            'bbox_min_long_side' => $long,
            'bbox_min_short_side' => $short,
            'units' => 1,
            'conversion_factor' => 2.0,
            'aspect_ratio' => (string) round($long / $short, 2),
        ];
    }
}
