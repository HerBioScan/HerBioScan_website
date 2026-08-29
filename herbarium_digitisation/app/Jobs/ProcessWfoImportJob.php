<?php

namespace App\Jobs;

use App\Events\WfoImportStatusUpdated;
use App\Models\WfoImportRun;
use App\Models\WfoName;
use App\Models\WfoSynonym;
use App\Models\WfoTaxon;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Process;

class ProcessWfoImportJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public const REQUIRED_FILES = ['name.tsv', 'taxon.tsv', 'synonym.tsv', 'reference.tsv', 'typematerial.tsv'];

    public int $tries = 1;

    public function __construct(public int $runId)
    {
    }

    public function handle(): void
    {
        $run = WfoImportRun::find($this->runId);

        if (!$run) {
            return;
        }

        try {
            $missing = $this->missingFiles($run->source_directory);
            if (!empty($missing)) {
                throw new \RuntimeException('Missing required file(s) in source directory: ' . implode(', ', $missing));
            }

            $run->update(['status' => 'filtering', 'started_at' => now()]);
            $this->broadcast($run);

            $filteredDir = storage_path("app/wfo_import/{$run->id}/filtered_{$run->genus}");

            $result = Process::timeout(600)->run([
                config('services.wfo_import.python_bin'),
                config('services.wfo_import.script_path'),
                '--input-dir', $run->source_directory,
                '--output-dir', $filteredDir,
                '--genus', $run->genus,
            ]);

            if (!$result->successful()) {
                throw new \RuntimeException('Genus filtering failed: ' . trim($result->errorOutput() . ' ' . $result->output()));
            }

            $run->update(['status' => 'importing']);
            $this->broadcast($run);

            $exitCode = Artisan::call('wfo:import', ['directory' => $filteredDir]);

            if ($exitCode !== 0) {
                throw new \RuntimeException('wfo:import failed: ' . trim(Artisan::output()));
            }

            $run->update([
                'status' => 'completed',
                'name_count' => WfoName::count(),
                'taxon_count' => WfoTaxon::count(),
                'synonym_count' => WfoSynonym::count(),
                'completed_at' => now(),
            ]);
            $this->broadcast($run);
        } catch (\Throwable $e) {
            $run->update([
                'status' => 'failed',
                'error_message' => $e->getMessage(),
                'completed_at' => now(),
            ]);
            $this->broadcast($run);
        }
    }

    private function missingFiles(string $directory): array
    {
        if (!is_dir($directory)) {
            return self::REQUIRED_FILES;
        }

        return array_values(array_filter(
            self::REQUIRED_FILES,
            fn ($file) => !is_file(rtrim($directory, '/\\') . DIRECTORY_SEPARATOR . $file),
        ));
    }

    /**
     * Broadcast failures (e.g. Reverb not running) must never mask the real
     * outcome already persisted on $run, nor crash the job — the DB row is
     * the source of truth; the live push is a best-effort convenience.
     */
    private function broadcast(WfoImportRun $run): void
    {
        if (!$run->initiated_by) {
            return;
        }

        try {
            broadcast(new WfoImportStatusUpdated(
                userId: $run->initiated_by,
                runId: $run->id,
                status: $run->status,
                errorMessage: $run->error_message,
                nameCount: $run->name_count,
                taxonCount: $run->taxon_count,
                synonymCount: $run->synonym_count,
            ));
        } catch (\Throwable $e) {
            Log::warning('WfoImportStatusUpdated broadcast failed', [
                'run_id' => $run->id,
                'error' => $e->getMessage(),
            ]);
        }
    }
}
