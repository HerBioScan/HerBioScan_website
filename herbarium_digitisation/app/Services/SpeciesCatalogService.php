<?php

namespace App\Services;

use Illuminate\Support\Facades\Cache;

class SpeciesCatalogService
{
    /**
     * The species the currently-loaded identification model actually covers
     * (class_id, species_name), sourced from the same CSV the AI service uses.
     */
    public function entries(): array
    {
        $path = $this->csvPath();

        if (!file_exists($path)) {
            return [];
        }

        // Parse once per CSV version; the mtime in the key invalidates on change.
        return Cache::remember(
            'species_catalog_entries:' . md5($path) . ':' . filemtime($path),
            now()->addDay(),
            fn () => $this->parseEntries($path),
        );
    }

    private function parseEntries(string $path): array
    {
        $rows = array_map(fn ($line) => str_getcsv($line, ',', '"', '\\'), file($path));
        array_shift($rows); // header

        return collect($rows)
            ->filter(fn ($row) => !empty($row) && isset($row[0], $row[1]))
            ->map(fn ($row) => [
                'class_id' => $row[0],
                'species_name' => $row[1],
                'category' => $row[2] ?? null,
                'total_images' => $row[3] ?? null,
                'herbarium_images' => $row[4] ?? null,
                'field_images' => $row[5] ?? null,
            ])
            ->values()
            ->all();
    }

    public function exists(): bool
    {
        return file_exists($this->csvPath());
    }

    public function names(): array
    {
        return array_column($this->entries(), 'species_name');
    }

    public function findByBinomial(string $name): ?array
    {
        $binomial = $this->binomial($name);

        if ($binomial === '') {
            return null;
        }

        foreach ($this->entries() as $entry) {
            if ($this->binomial($entry['species_name']) === $binomial) {
                return $entry;
            }
        }

        return null;
    }

    private function binomial(string $name): string
    {
        $tokens = preg_split('/\s+/', trim($name));
        return implode(' ', array_slice($tokens, 0, 2));
    }

    private function csvPath(): string
    {
        return storage_path('app/public/identification_pipeline/class_statistics_without_test.csv');
    }
}
