<?php

namespace App\Services;

/**
 * Filters a World Flora Online (WFO) Backbone data dump down to a single genus,
 * producing the reduced TSV set that the wfo:import command loads.
 *
 * Source files are streamed row by row (the full backbone name.tsv is over a
 * million rows); only the matching rows are held in memory.
 */
class WfoGenusFilter
{
    public const TABLES = ['name', 'taxon', 'synonym', 'reference', 'typematerial'];

    /**
     * @return array<string, int> row count written per table
     */
    public function filter(string $inputDir, string $outputDir, string $genus): array
    {
        $inputDir = rtrim($inputDir, '/\\');
        $outputDir = rtrim($outputDir, '/\\');

        // 1. Names directly assigned to the target genus (covers species, subspecies, varieties, etc.)
        $names = $this->select("$inputDir/name.tsv", ['ID', 'genus'], fn ($row) => $row['genus'] === $genus);
        $nameIds = array_fill_keys(array_column($names['rows'], 'ID'), true);

        // 2. Accepted taxon records for those names
        $taxa = $this->select("$inputDir/taxon.tsv", ['ID', 'nameID'], fn ($row) => isset($nameIds[$row['nameID']]));
        $taxonIds = array_fill_keys(array_column($taxa['rows'], 'ID'), true);

        // 3. Synonyms: either the synonym's own name is in the genus, or it points
        //    (via taxonID) to an accepted taxon we've already identified as the genus
        $synonyms = $this->select(
            "$inputDir/synonym.tsv",
            ['nameID', 'taxonID'],
            fn ($row) => isset($nameIds[$row['nameID']]) || isset($taxonIds[$row['taxonID']]),
        );

        // Pull in synonym name records whose genus field didn't match directly
        // (e.g. a basionym originally described under a different genus)
        $extraNameIds = array_diff_key(array_fill_keys(array_column($synonyms['rows'], 'nameID'), true), $nameIds);
        if ($extraNameIds) {
            $extra = $this->select("$inputDir/name.tsv", ['ID'], fn ($row) => isset($extraNameIds[$row['ID']]));
            array_push($names['rows'], ...$extra['rows']);
            $nameIds += $extraNameIds;
        }

        // 4. Type material for every relevant name (accepted + synonyms)
        $typematerial = $this->select("$inputDir/typematerial.tsv", ['nameID'], fn ($row) => isset($nameIds[$row['nameID']]));

        // 5. References cited by any of the rows collected above
        $refIds = [];
        foreach ([$names, $taxa, $synonyms] as $table) {
            foreach ($table['rows'] as $row) {
                if (($row['referenceID'] ?? '') !== '') {
                    $refIds[$row['referenceID']] = true;
                }
            }
        }
        $references = $this->select("$inputDir/reference.tsv", ['ID'], fn ($row) => isset($refIds[$row['ID']]));

        if (!is_dir($outputDir) && !mkdir($outputDir, 0777, true) && !is_dir($outputDir)) {
            throw new \RuntimeException("Could not create output directory: $outputDir");
        }

        $results = [
            'name' => $names,
            'taxon' => $taxa,
            'synonym' => $synonyms,
            'typematerial' => $typematerial,
            'reference' => $references,
        ];

        $counts = [];
        foreach ($results as $table => $result) {
            $this->write("$outputDir/$table.tsv", $result['header'], $result['rows']);
            $counts[$table] = count($result['rows']);
        }

        return $counts;
    }

    /**
     * Stream a CSV-quoted TSV and keep the rows (keyed by header) that pass $keep.
     *
     * @param  string[]  $requiredColumns
     * @return array{header: string[], rows: array<int, array<string, string>>}
     */
    private function select(string $path, array $requiredColumns, callable $keep): array
    {
        $handle = @fopen($path, 'r');
        if ($handle === false) {
            throw new \RuntimeException("Could not open $path");
        }

        try {
            $header = fgetcsv($handle, null, "\t", '"', '');
            if ($header === false) {
                throw new \RuntimeException("$path is empty");
            }
            // Strip a UTF-8 BOM so the first column name still matches.
            $header[0] = preg_replace('/^\xEF\xBB\xBF/', '', $header[0]);

            $missing = array_diff($requiredColumns, $header);
            if ($missing) {
                throw new \RuntimeException(basename($path) . ' is missing column(s): ' . implode(', ', $missing));
            }

            $width = count($header);
            $rows = [];
            while (($fields = fgetcsv($handle, null, "\t", '"', '')) !== false) {
                if ($fields === [null]) {
                    continue; // blank line
                }
                $fields = array_pad(array_slice($fields, 0, $width), $width, '');
                $row = array_combine($header, $fields);
                if ($keep($row)) {
                    $rows[] = $row;
                }
            }
        } finally {
            fclose($handle);
        }

        return ['header' => $header, 'rows' => $rows];
    }

    /**
     * @param  string[]  $header
     * @param  array<int, array<string, string>>  $rows
     */
    private function write(string $path, array $header, array $rows): void
    {
        $handle = @fopen($path, 'w');
        if ($handle === false) {
            throw new \RuntimeException("Could not write $path");
        }

        try {
            fputcsv($handle, $header, "\t", '"', '');
            foreach ($rows as $row) {
                fputcsv($handle, array_values($row), "\t", '"', '');
            }
        } finally {
            fclose($handle);
        }
    }
}
