<?php

namespace App\Console\Commands;

use App\Models\ExtractJob;
use App\Models\HerbariumSheets;
use App\Models\Institutions;
use App\Models\PlantSpecies;
use App\Services\UploadStorageService;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Storage;
use ZipArchive;

/**
 * Dumps real, already-run digitisation jobs into the fixtures RealDigitisationJobSeeder replays:
 *   database/data/real_jobs/jobs.json   (tracked in git)
 *   <out>/dataset30-seed.zip            (images; uploaded to Hugging Face, fetched by
 *                                        `fetch_models.py --digitisation-samples`)
 *
 * Zip entries are paths relative to herbarium_digitisation/, so the zip extracts straight in:
 *   uploads/<stored_path>                   originals + upright copies (local filesystem root)
 *   storage/app/public/<s3 key>             thumbnails, corrected, artifacts; the SEED_DATA flow's
 *                                           `storage:migrate-to-s3` pushes them to S3 under the same key
 *
 * external_job_id is kept as-is on purpose: the S3 keys embed it. Row order is preserved because
 * DigitisationController::outputs() pairs plant_measurements with callback_payload.results_data
 * by position (no image FK exists).
 */
class ExportDigitisationSeed extends Command
{
    protected $signature = 'digitisation:export-seed
        {--job-name-prefix=Dataset30 : Export jobs whose job_name starts with this}
        {--out= : Directory for the zip (default storage/app/seed-export)}
        {--data-dir= : Directory for jobs.json (default database/data/real_jobs)}
        {--no-assets : Write jobs.json only}';

    protected $description = 'Export real digitisation jobs to a seeder fixture (jobs.json + asset zip).';

    /** Keys never exported: re-created by the seeder. */
    private const DROP = ['job_id', 'image_id', 'component_id', 'measurement_id', 'artifact_id', 'sheet_id', 'created_at', 'updated_at'];

    /** @var array<string,string> zip entry => absolute source file */
    private array $files = [];

    /** @var array<int,string> */
    private array $missing = [];

    public function handle(UploadStorageService $uploads): int
    {
        $prefix = (string) $this->option('job-name-prefix');
        $jobs = ExtractJob::query()
            ->where('job_name', 'like', $prefix.'%')
            ->with(['user', 'images.components', 'artifacts', 'measurements'])
            ->orderBy('job_id')
            ->get();

        if ($jobs->isEmpty()) {
            $this->error("No jobs with job_name starting '{$prefix}'.");

            return self::FAILURE;
        }

        $out = [];
        foreach ($jobs as $job) {
            $out[] = $this->exportJob($job, $uploads);
        }

        $dir = $this->option('data-dir') ?: database_path('data/real_jobs');
        if (! is_dir($dir)) {
            mkdir($dir, 0755, true);
        }
        file_put_contents(
            $dir.'/jobs.json',
            json_encode(['jobs' => $out], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)
        );
        $this->info(count($out)." jobs -> {$dir}/jobs.json");

        foreach ($this->missing as $m) {
            $this->warn("missing file: {$m}");
        }

        if (! $this->option('no-assets')) {
            $this->writeZip();
        }

        return self::SUCCESS;
    }

    private function exportJob(ExtractJob $job, UploadStorageService $uploads): array
    {
        $row = $this->clean($job->attributesToArray(), ['user_id']);
        $row['user_email'] = $job->user?->email;

        $row['images'] = $job->images->sortBy('image_id')->values()->map(function ($img) use ($uploads) {
            $r = $this->clean($img->attributesToArray(), ['job_id', 'reviewed_by']);
            $r['components'] = $img->components->sortBy('component_id')->values()
                ->map(fn ($c) => $this->clean($c->attributesToArray(), ['image_id', 'reviewed_by']))->all();

            foreach (['stored_path', 'upright_path'] as $col) {
                if ($img->{$col}) {
                    $this->addFile('uploads/'.preg_replace('#^/?uploads/#', '', str_replace('\\', '/', $img->{$col})), $uploads->absolutePath($img->{$col}));
                }
            }
            foreach (['thumbnail_path', 'corrected_path'] as $col) {
                if ($img->{$col}) {
                    $this->addS3($img->{$col});
                }
            }

            $sheet = HerbariumSheets::where('source_image_id', $img->image_id)->first();
            $r['sheet'] = $sheet ? $this->clean($sheet->attributesToArray(), ['source_image_id', 'plant_id', 'institution_id']) + [
                // plant_id / institution_id are re-resolved by name at seed time.
                'plant_species' => $sheet->plant_id ? PlantSpecies::find($sheet->plant_id)?->scientific_name : null,
                // the institutions row's name; the sheet's own institution_name can be worded differently
                'institution' => $sheet->institution_id ? Institutions::find($sheet->institution_id)?->institution_name : null,
            ] : null;

            return $r;
        })->all();

        $row['artifacts'] = $job->artifacts->sortBy('artifact_id')->values()->map(function ($a) {
            if ($a->isStored()) {
                $this->addS3($a->storage_path, $a->storage_disk);
            }

            return $this->clean($a->attributesToArray(), ['job_id']);
        })->all();

        // measurement_id ascending: outputs() pairs these with callback_payload.results_data by index.
        $row['measurements'] = $job->measurements->sortBy('measurement_id')->values()
            ->map(fn ($m) => $this->clean($m->attributesToArray(), ['job_id']))->all();

        return $row;
    }

    private function clean(array $attrs, array $extraDrop = []): array
    {
        return array_diff_key($attrs, array_flip(array_merge(self::DROP, $extraDrop)));
    }

    private function addFile(string $entry, string $abs): void
    {
        is_file($abs) ? $this->files[$entry] = $abs : $this->missing[] = $abs;
    }

    /** Pull an S3 object into a temp file so it can be zipped. */
    private function addS3(string $key, ?string $disk = null): void
    {
        $entry = 'storage/app/public/'.ltrim($key, '/');
        if (isset($this->files[$entry])) {
            return;
        }
        $d = Storage::disk($disk ?: 's3');
        if (! $d->exists($key)) {
            $this->missing[] = "s3:{$key}";

            return;
        }
        $tmp = tempnam(sys_get_temp_dir(), 'dseed');
        file_put_contents($tmp, $d->get($key));
        $this->files[$entry] = $tmp;
    }

    private function writeZip(): void
    {
        $dir = $this->option('out') ?: storage_path('app/seed-export');
        if (! is_dir($dir)) {
            mkdir($dir, 0755, true);
        }
        $path = $dir.'/dataset30-seed.zip';
        @unlink($path);

        $zip = new ZipArchive();
        $zip->open($path, ZipArchive::CREATE);
        foreach ($this->files as $entry => $abs) {
            $zip->addFile($abs, $entry);
        }
        $zip->close();
        $this->info(count($this->files)." files -> {$path}");
    }
}
