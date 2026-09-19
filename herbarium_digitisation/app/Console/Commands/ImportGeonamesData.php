<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;

class ImportGeonamesData extends Command
{
    protected $signature = 'geonames:import {path : Path to a GeoNames country export TSV, plain or .gz (e.g. F:/MY/MY.txt)}';
    protected $description = 'Full-replace load of a GeoNames country TSV into geonames + geoname_alternate_names via Postgres COPY';

    // Standard GeoNames `geoname` table column order (geonames.org/export/, no header row).
    private const SOURCE_COLUMNS = [
        'geonameid', 'name', 'asciiname', 'alternatenames', 'latitude', 'longitude',
        'featureclass', 'featurecode', 'countrycode', 'cc2',
        'admin1code', 'admin2code', 'admin3code', 'admin4code',
        'population', 'elevation', 'dem', 'timezone', 'modificationdate',
    ];

    public function handle(): int
    {
        if (!extension_loaded('pgsql')) {
            $this->error('The native pgsql PHP extension is required (COPY is not reachable through PDO).');
            return self::FAILURE;
        }

        if (!extension_loaded('zlib')) {
            $this->error('The zlib PHP extension is required to read the gzipped GeoNames file.');
            return self::FAILURE;
        }

        $path = $this->argument('path');
        if (!is_file($path)) {
            $this->error("File not found: {$path}");
            return self::FAILURE;
        }

        $conn = $this->connectRaw();

        pg_query($conn, 'BEGIN');
        try {
            // Child-then-parent order: alternate names reference geonames.geoname_id.
            pg_query($conn, 'TRUNCATE TABLE geoname_alternate_names, geonames RESTART IDENTITY CASCADE');

            $this->info("Loading geonames from {$path}...");
            $this->loadFromFile($conn, $path);

            $counts = pg_fetch_row(pg_query($conn, 'SELECT (SELECT COUNT(*) FROM geonames), (SELECT COUNT(*) FROM geoname_alternate_names)'));

            pg_query($conn, 'COMMIT');

            $this->info("Import complete: {$counts[0]} geonames, {$counts[1]} alternate names.");
        } catch (\Throwable $e) {
            pg_query($conn, 'ROLLBACK');
            $this->error('Import failed, rolled back: '.$e->getMessage());
            return self::FAILURE;
        } finally {
            pg_close($conn);
        }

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
     * Stage the raw file in a TEMP table (all columns as text, NULL '' turns
     * empty fields into real SQL NULLs), then fan it out into geonames plus
     * one row per comma-split entry in alternatenames.
     *
     * @param resource $conn
     */
    private function loadFromFile($conn, string $path): void
    {
        $columnDefs = implode(', ', array_map(fn ($c) => "\"{$c}\" text", self::SOURCE_COLUMNS));
        if (pg_query($conn, "CREATE TEMP TABLE staging_geonames ({$columnDefs})") === false) {
            throw new \RuntimeException('Could not create staging table: '.pg_last_error($conn));
        }

        $this->copyFile($conn, $path);

        $insertGeonames = <<<'SQL'
            INSERT INTO geonames (
                geoname_id, name, ascii_name, latitude, longitude,
                feature_class, feature_code, country_code,
                admin1_code, admin2_code, admin3_code, admin4_code,
                population, elevation, dem, timezone, modification_date
            )
            SELECT
                geonameid::bigint, name, asciiname, latitude::numeric, longitude::numeric,
                featureclass, featurecode, countrycode,
                admin1code, admin2code, admin3code, admin4code,
                population::bigint, elevation::int, dem::int, timezone, modificationdate::date
            FROM staging_geonames
            SQL;

        if (pg_query($conn, $insertGeonames) === false) {
            throw new \RuntimeException('Could not load geonames from staging: '.pg_last_error($conn));
        }

        $insertAlternateNames = <<<'SQL'
            INSERT INTO geoname_alternate_names (geoname_id, alternate_name)
            SELECT DISTINCT geonameid::bigint, trim(alt.value)
            FROM staging_geonames, unnest(string_to_array(alternatenames, ',')) AS alt(value)
            WHERE alternatenames IS NOT NULL AND trim(alt.value) <> ''
            SQL;

        if (pg_query($conn, $insertAlternateNames) === false) {
            throw new \RuntimeException('Could not load geoname_alternate_names from staging: '.pg_last_error($conn));
        }
    }

    /**
     * @param resource $conn
     */
    private function copyFile($conn, string $path): void
    {
        $columnList = implode(', ', self::SOURCE_COLUMNS);
        // GeoNames exports are plain tab-delimited text with no header and no CSV
        // quoting, so FORMAT text is correct here (unlike a CSV-quoted TSV source).
        $sql = "COPY staging_geonames ({$columnList}) FROM STDIN WITH (FORMAT text, DELIMITER E'\\t', NULL '')";

        if (pg_query($conn, $sql) === false) {
            throw new \RuntimeException('COPY failed to start: '.pg_last_error($conn));
        }

        // gzopen reads both gzip and plain files, so .txt and .txt.gz share one path.
        $handle = gzopen($path, 'r');
        while (($line = gzgets($handle)) !== false) {
            if (pg_put_line($conn, $line) === false) {
                gzclose($handle);
                throw new \RuntimeException('COPY write failed: '.pg_last_error($conn));
            }
        }
        gzclose($handle);

        // No "\." sentinel: pg_end_copy() sends the real CopyDone protocol message,
        // and a literal sentinel line here would just be inserted as bogus data.
        if (pg_end_copy($conn) === false) {
            throw new \RuntimeException('COPY failed to finish: '.pg_last_error($conn));
        }
    }
}
