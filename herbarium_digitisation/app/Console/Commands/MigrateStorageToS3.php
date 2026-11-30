<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\Storage;

class MigrateStorageToS3 extends Command
{
    protected $signature = 'storage:migrate-to-s3
                            {--dry-run : List files that would be migrated without copying}
                            {--force : Overwrite files that already exist on s3}';

    protected $description = 'Migrate all files from the public disk to SeaweedFS (s3 disk)';

    public function handle(): int
    {
        $dryRun = (bool) $this->option('dry-run');
        $force  = (bool) $this->option('force');

        $this->info($dryRun
            ? 'Dry run — no files will be copied.'
            : 'Migrating files from public disk to s3...'
        );

        $files = $this->filesUnder(Storage::disk('public')->path(''));

        if (empty($files)) {
            $this->warn('No files found on public disk.');
            return self::SUCCESS;
        }

        $total   = count($files);
        $copied  = 0;
        $skipped = 0;
        $failed  = 0;

        $bar = $this->output->createProgressBar($total);
        $bar->start();

        foreach ($files as $path) {
            $bar->advance();

            if (!$force && Storage::disk('s3')->exists($path)) {
                $skipped++;
                continue;
            }

            if ($dryRun) {
                $this->newLine();
                $this->line("  would copy: {$path}");
                $copied++;
                continue;
            }

            try {
                $stream = Storage::disk('public')->readStream($path);

                if (!is_resource($stream)) {
                    $this->newLine();
                    $this->warn("  failed to read: {$path}");
                    $failed++;
                    continue;
                }

                Storage::disk('s3')->writeStream($path, $stream);
                fclose($stream);
                $copied++;
            } catch (\Throwable $e) {
                $this->newLine();
                $this->warn("  failed: {$path} — {$e->getMessage()}");
                $failed++;
            }
        }

        $bar->finish();
        $this->newLine(2);

        $this->table(
            ['Metric', 'Count'],
            [
                ['Total files found',              $total],
                [$dryRun ? 'Would copy' : 'Copied', $copied],
                ['Skipped (already on s3)',         $skipped],
                ['Failed',                          $failed],
            ]
        );

        if ($failed > 0) {
            $this->error("{$failed} file(s) failed to migrate. Check warnings above.");
            return self::FAILURE;
        }

        $this->info($dryRun ? 'Dry run complete.' : 'Migration complete.');
        return self::SUCCESS;
    }

    /**
     * Every file under $root, as paths relative to it. Uses scandir because PHP's directory iterators
     * (behind Storage::allFiles) stop early on large folders of Docker's Windows bind mount.
     *
     * @return array<int, string>
     */
    private function filesUnder(string $root, string $prefix = ''): array
    {
        $files = [];
        foreach (array_diff(scandir($root.$prefix), ['.', '..']) as $name) {
            $path = $prefix.$name;
            if (is_dir($root.$path)) {
                array_push($files, ...$this->filesUnder($root, $path.'/'));
            } else {
                $files[] = $path;
            }
        }

        return $files;
    }
}
