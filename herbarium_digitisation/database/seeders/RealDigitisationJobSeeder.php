<?php

namespace Database\Seeders;

use App\Models\ExtractJob;
use App\Models\ExtractJobArtifact;
use App\Models\ExtractJobComponent;
use App\Models\ExtractJobImage;
use App\Models\HerbariumSheets;
use App\Models\Institutions;
use App\Models\PlantMeasurement;
use App\Models\PlantSpecies;
use App\Models\User;
use App\Services\PlantSpeciesResolutionService;
use App\Services\UploadStorageService;
use App\Support\SheetLocation;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;

/**
 * Replays real digitisation jobs captured by `php artisan digitisation:export-seed`
 * (database/data/real_jobs/jobs.json). Idempotent: a job whose external_job_id already exists
 * is skipped, so re-running never duplicates. Image files come from
 * `python fetch_models.py --digitisation-samples` (see handover/QUICKSTART.md).
 *
 * Runs last in DatabaseSeeder so PlantMeasurementSeeder (first two completed jobs) and
 * DemoLeafMeasurementSeeder (sheets with no source_image_id) are untouched.
 */
class RealDigitisationJobSeeder extends Seeder
{
    public function run(): void
    {
        $file = database_path('data/real_jobs/jobs.json');
        if (! is_file($file)) {
            $this->command?->warn('real_jobs/jobs.json not found; skipping real digitisation jobs.');

            return;
        }

        $jobs = json_decode(file_get_contents($file), true)['jobs'] ?? [];
        $uploads = app(UploadStorageService::class);
        $fallbackUser = User::where('email', 'test@example.com')->value('user_id');
        $made = 0;

        foreach ($jobs as $data) {
            if (ExtractJob::where('external_job_id', $data['external_job_id'])->exists()) {
                continue;
            }

            DB::transaction(function () use ($data, $fallbackUser) {
                $this->seedJob($data, $fallbackUser);
            });
            $made++;

            $stored = $data['images'][0]['stored_path'] ?? null;
            if ($stored && ! is_file($uploads->absolutePath($stored))) {
                $this->command?->warn("original missing for {$data['job_name']} ({$stored}); run fetch_models.py --digitisation-samples");
            }
        }

        $this->command?->info("Real digitisation jobs: {$made} seeded, ".(count($jobs) - $made).' already present.');
    }

    private function seedJob(array $data, ?int $fallbackUser): void
    {
        $userId = ! empty($data['user_email'])
            ? User::where('email', $data['user_email'])->value('user_id')
            : null;

        $job = ExtractJob::create(
            array_diff_key($data, array_flip(['images', 'artifacts', 'measurements', 'user_email']))
            + ['user_id' => $userId ?? $fallbackUser]
        );

        foreach ($data['images'] as $img) {
            $components = $img['components'] ?? [];
            $sheet = $img['sheet'] ?? null;
            unset($img['components'], $img['sheet']);

            $image = ExtractJobImage::create($img + ['job_id' => $job->job_id]);

            foreach ($components as $c) {
                ExtractJobComponent::create($c + ['image_id' => $image->image_id]);
            }

            if ($sheet) {
                $species = $sheet['plant_species'] ?? null;
                $institution = $sheet['institution'] ?? null;
                unset($sheet['plant_species'], $sheet['institution']);
                HerbariumSheets::create([
                    ...$sheet,
                    'source_image_id' => $image->image_id,
                    'plant_id' => $species ? $this->plantId($species) : null,
                    'institution_id' => $institution ? Institutions::where('institution_name', $institution)->value('institution_id') : null,
                    // the export has no region (it is null in the file): read it off the locality, as for the GBIF sheets
                    'region' => $sheet['region'] ?? SheetLocation::region(
                        $sheet['country'] ?? null,
                        isset($sheet['latitude']) ? (float) $sheet['latitude'] : null,
                        isset($sheet['longitude']) ? (float) $sheet['longitude'] : null,
                        $sheet['locality'] ?? null,
                    ),
                ]);
            }
        }

        foreach ($data['artifacts'] as $a) {
            ExtractJobArtifact::create($a + ['job_id' => $job->job_id]);
        }

        // Already ordered by measurement_id in the export; insert one by one to keep ids ascending.
        foreach ($data['measurements'] as $m) {
            PlantMeasurement::create($m + ['job_id' => $job->job_id]);
        }

        // The export carries component_type = null (Herbascan never sent it); the class is on the
        // component, matched by leaf_name - the same fill the live callback runs after ingest.
        PlantMeasurement::fillComponentTypes($job->job_id);
    }

    /** Same resolver the live app used when the sheet was saved; falls back to an exact name match. */
    private function plantId(string $name): ?int
    {
        return app(PlantSpeciesResolutionService::class)->resolveOrCreate($name)?->plant_id
            ?? PlantSpecies::where('scientific_name', $name)->value('plant_id');
    }
}
