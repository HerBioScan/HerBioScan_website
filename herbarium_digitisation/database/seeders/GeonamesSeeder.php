<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;

class GeonamesSeeder extends Seeder
{
    private const CHUNK_SIZE = 500;

    private const COVERED_COUNTRIES = ['BN', 'ID', 'MY', 'PH', 'LK', 'TH', 'VN'];

    public function run(): void
    {
        $dir = database_path('seeders/geonames-asia');

        $files = glob($dir . '/*.txt');
        $files = array_filter($files, function ($f) {
            $code = strtoupper(pathinfo($f, PATHINFO_FILENAME));

            return in_array($code, self::COVERED_COUNTRIES, true);
        });

        $total = 0;

        foreach ($files as $file) {
            $country = strtoupper(pathinfo($file, PATHINFO_FILENAME));
            $this->command->getOutput()->writeln("  Importing {$country}...");

            $handle = fopen($file, 'r');
            if ($handle === false) {
                $this->command->getOutput()->writeln("  <error>Cannot open {$file}</error>");
                continue;
            }

            $chunk = [];

            while (($line = fgets($handle)) !== false) {
                $cols = explode("\t", rtrim($line, "\r\n"));

                if (count($cols) < 18) {
                    continue;
                }

                $chunk[] = [
                    'geoname_id'   => (int) $cols[0],
                    'name'         => mb_substr($cols[1], 0, 200),
                    'ascii_name'   => mb_substr($cols[2], 0, 200) ?: null,
                    'latitude'     => is_numeric($cols[4]) ? (float) $cols[4] : null,
                    'longitude'    => is_numeric($cols[5]) ? (float) $cols[5] : null,
                    'feature_class' => $cols[6] ?: null,
                    'feature_code' => $cols[7] ?: null,
                    'country_code' => $cols[8] ?: null,
                    'admin1_code'  => mb_substr($cols[10], 0, 20) ?: null,
                    'admin2_code'  => mb_substr($cols[11], 0, 80) ?: null,
                    'population'   => is_numeric($cols[14]) ? (int) $cols[14] : 0,
                    'elevation'    => is_numeric($cols[15]) ? (int) $cols[15] : null,
                    'timezone'     => mb_substr($cols[17], 0, 40) ?: null,
                ];

                if (count($chunk) >= self::CHUNK_SIZE) {
                    DB::table('geonames')->insertOrIgnore($chunk);
                    $total += count($chunk);
                    $chunk = [];
                }
            }

            if ($chunk) {
                DB::table('geonames')->insertOrIgnore($chunk);
                $total += count($chunk);
            }

            fclose($handle);
        }

        $this->command->getOutput()->writeln("  Done. {$total} rows inserted.");
    }
}
