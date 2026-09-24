<?php

namespace App\Console\Commands;

use App\Services\WfoGenusFilter;
use Illuminate\Console\Command;

class FilterWfoGenus extends Command
{
    protected $signature = 'wfo:filter-genus
        {input-dir : Folder containing the full WFO tsv files}
        {--output-dir= : Where to write filtered tsv files (default: <input-dir>/filtered_<genus>)}
        {--genus=Dipterocarpus : Genus name to filter on}';
    protected $description = 'Filter a WFO Backbone data dump down to a single genus';

    public function handle(WfoGenusFilter $filter): int
    {
        $inputDir = rtrim($this->argument('input-dir'), '/\\');
        $genus = $this->option('genus');
        $outputDir = $this->option('output-dir') ?: "$inputDir/filtered_$genus";

        try {
            $counts = $filter->filter($inputDir, $outputDir, $genus);
        } catch (\Throwable $e) {
            $this->error($e->getMessage());
            return self::FAILURE;
        }

        $this->info("Genus: $genus");
        foreach ($counts as $table => $count) {
            $this->line(sprintf('  %-14s %d', "$table:", $count));
        }
        $this->info("Written to: $outputDir");

        return self::SUCCESS;
    }
}
