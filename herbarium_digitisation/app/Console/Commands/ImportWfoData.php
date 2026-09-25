<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;

class ImportWfoData extends Command
{
    protected $signature = 'wfo:import {directory : Folder containing name.tsv, taxon.tsv, synonym.tsv}';
    protected $description = 'Full-replace load of the WFO name/taxon/synonym tables from TSV files via Postgres COPY';

    private const FINAL_COLUMNS = [
        'wfo_names' => ['id', 'scientific_name', 'authorship', 'rank', 'genus', 'specific_epithet'],
        'wfo_taxa' => ['id', 'name_id'],
        'wfo_synonyms' => ['id', 'taxon_id', 'name_id'],
    ];

    private const FILES = [
        'wfo_names' => 'name.tsv',
        'wfo_taxa' => 'taxon.tsv',
        'wfo_synonyms' => 'synonym.tsv',
    ];

    public function handle(): int
    {
        if (!extension_loaded('pgsql')) {
            $this->error('The native pgsql PHP extension is required (COPY FORMAT csv is not reachable through PDO).');
            return self::FAILURE;
        }

        $dir = rtrim($this->argument('directory'), '/\\');
        foreach (self::FILES as $file) {
            if (!is_file("$dir/$file")) {
                $this->error("Missing file: $dir/$file");
                return self::FAILURE;
            }
        }

        $conn = $this->connectRaw();

        pg_query($conn, 'BEGIN');
        try {
            // Parent-to-child order so each COPY's foreign keys already resolve.
            pg_query($conn, 'TRUNCATE TABLE wfo_synonyms, wfo_taxa, wfo_names RESTART IDENTITY CASCADE');

            foreach (self::FILES as $table => $file) {
                $this->info("Loading {$table} from {$file}...");
                $this->loadTable($conn, $table, "$dir/$file");
            }

            pg_query($conn, 'COMMIT');
        } catch (\Throwable $e) {
            pg_query($conn, 'ROLLBACK');
            $this->error('Import failed, rolled back: '.$e->getMessage());
            return self::FAILURE;
        } finally {
            pg_close($conn);
        }

        $this->info('WFO data import complete.');
        return self::SUCCESS;
    }

    /**
     * @return resource
     */
    private function connectRaw()
    {
        $config = config('database.connections.'.config('database.default'));
        $escape = fn ($value) => "'".addcslashes((string) $value, "\\'")."'";

        $dsn = sprintf(
            'host=%s port=%s dbname=%s user=%s password=%s',
            $escape($config['host']),
            $escape($config['port']),
            $escape($config['database']),
            $escape($config['username']),
            $escape($config['password']),
        );

        $conn = @pg_connect($dsn);
        if ($conn === false) {
            throw new \RuntimeException('Could not open a raw pgsql connection for COPY import.');
        }

        return $conn;
    }

    /**
     * Stage the full source row in a TEMP table, then keep only the columns the
     * app actually uses in the real table. TEMP tables are session-scoped and
     * disappear automatically when the connection closes.
     *
     * @param resource $conn
     */
    private function loadTable($conn, string $table, string $path): void
    {
        $staging = "staging_{$table}";
        $finalColumns = self::FINAL_COLUMNS[$table];
        // WFO adds/removes columns between releases (e.g. taxon.tsv gained alternativeID
        // in 2026-06), so take the column layout from the file's own header row.
        $sourceColumns = $this->readHeader($path);

        $missing = array_diff($finalColumns, $sourceColumns);
        if ($missing) {
            throw new \RuntimeException("{$table} source file is missing column(s): ".implode(', ', $missing));
        }

        $columnDefs = implode(', ', array_map(fn ($c) => "\"{$c}\" text", $sourceColumns));
        if (pg_query($conn, "CREATE TEMP TABLE {$staging} ({$columnDefs})") === false) {
            throw new \RuntimeException("Could not create staging table for {$table}: ".pg_last_error($conn));
        }

        $this->copyFile($conn, $staging, $sourceColumns, $path);

        $finalList = implode(', ', $finalColumns);
        if (pg_query($conn, "INSERT INTO {$table} ({$finalList}) SELECT {$finalList} FROM {$staging}") === false) {
            throw new \RuntimeException("Could not load {$table} from staging: ".pg_last_error($conn));
        }
    }

    /**
     * Header row of a source TSV as snake_case column names (scientificName -> scientific_name).
     *
     * @return string[]
     */
    private function readHeader(string $path): array
    {
        $handle = fopen($path, 'r');
        $line = fgets($handle);
        fclose($handle);

        $line = preg_replace('/^\xEF\xBB\xBF/', '', rtrim((string) $line, "\r\n"));

        return array_map(function ($name) {
            $name = preg_replace('/ID$/', 'Id', trim($name));

            return strtolower(preg_replace('/(?<!^)[A-Z]/', '_$0', $name));
        }, explode("\t", $line));
    }

    /**
     * @param resource $conn
     */
    private function copyFile($conn, string $table, array $columns, string $path): void
    {
        $columnList = implode(', ', $columns);
        // Source files are CSV-quoted TSVs (fields wrapped in double quotes when needed),
        // not plain COPY text format, so FORMAT csv with a tab delimiter is required.
        $sql = "COPY {$table} ({$columnList}) FROM STDIN WITH (FORMAT csv, DELIMITER E'\\t', HEADER true, QUOTE '\"', NULL '')";

        if (pg_query($conn, $sql) === false) {
            throw new \RuntimeException("COPY failed to start for {$table}: ".pg_last_error($conn));
        }

        $handle = fopen($path, 'r');
        while (($line = fgets($handle)) !== false) {
            if (pg_put_line($conn, $line) === false) {
                fclose($handle);
                throw new \RuntimeException("COPY write failed for {$table}: ".pg_last_error($conn));
            }
        }
        fclose($handle);

        // No "\." sentinel: that end-of-data marker only applies to the default
        // text format. With FORMAT csv it would be parsed as a bogus extra row.
        // pg_end_copy() sends the real CopyDone protocol message.
        if (pg_end_copy($conn) === false) {
            throw new \RuntimeException("COPY failed to finish for {$table}: ".pg_last_error($conn));
        }
    }
}
