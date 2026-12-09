<?php

namespace App\Support;

use Illuminate\Support\Facades\DB;

/**
 * Where a herbarium sheet was collected, as far as its record tells.
 *
 * The GBIF sheets in the mock data carry coordinates that were geocoded from the locality text, not
 * read from a GPS: whenever the gazetteer could not place a locality it fell back to the centroid of
 * the country, state or district. Such a coordinate is shared by many unrelated sheets and lies near the
 * centroid of a country or first-level administrative unit (state / province). centroidKeys() finds
 * the coordinate pairs that are both: shared by MIN_SHARED or more sheets AND within TOLERANCE_DEGREES of
 * a centroid of the list in database/data/centroids/ (see its README). Either alone is not enough: a
 * frequently collected locality is shared too, and a sheet near a centroid may be a genuine site. The
 * gazetteer behind the mock data is not the one that list comes from, so its fallbacks sit 10 to 64 km
 * away from the list's centroids, hence the tolerance of half a degree.
 *
 * region() reads the locality text first (it names the state or island), and only trusts the
 * coordinates when they are not a country-wide fallback.
 *
 * docs/paper-figure/build_sheet_lists.py applies the same rules in Python to write the figure's sheet
 * lists; tests/Unit/SheetLocationTest.php pins the cases the two must agree on.
 */
class SheetLocation
{
    /** A coordinate pair this many sheets share is a gazetteer fallback, not a collecting site ... */
    public const MIN_SHARED = 8;

    /** ... when it also lies this close (degrees of latitude and of longitude) to a country or state / province centroid. */
    public const TOLERANCE_DEGREES = 0.5;

    /** @var array<string, list<array{0: float, 1: float}>>|null centroids by TOLERANCE_DEGREES grid cell */
    private static ?array $grid = null;

    /** Country-wide fallbacks seen in the mock data: no regional information at all. */
    private const COUNTRY_CENTROIDS = [
        '3.995139,102.06181',    // Malaysia
        '4.533421,114.528851',   // Brunei Darussalam
        '0.111569,113.319607',   // Indonesia
        '13.039578,101.700169',  // Thailand
        '7.68951,125.236765',    // Philippines
        '19.25876,95.926998',    // Myanmar
        '7.877223,80.639027',    // Sri Lanka
        '15.974666,107.863748',  // Viet Nam
        '12.547441,105.132707',  // Cambodia
        '31.291245,79.08375',    // India / Bangladesh
        '1.345266,103.823853',   // Singapore
    ];

    /** Region names a locality string can state outright, by country. */
    private const TEXT_REGIONS = [
        'Malaysia' => [
            'Sabah' => '/\bSabah\b|North Borneo|Sandakan|Tawau|Sipitang|Beaufort|Tenom|Kinabalu|Sepilok|Kinabatangan|Lahad Datu|Keningau/i',
            'Sarawak' => '/\bSarawak\b|Kuching|Bintulu|\bMiri\b|\bKapit\b|Limbang|Lundu|Belaga|\bBaram\b/i',
            'Peninsular Malaysia' => '/Pahang|Selangor|Kelantan|Johor|Perak|Tre?ngganu|Kedah|Negeri Sembilan|Malacca|Melaka|Penang|Pulau Pinang|Perlis|Semenanjung|Malay Peninsula|Kepong|Kuala Lumpur|Kuantan|Seremban|Ipoh|Taman Negara|Cameron Highlands/i',
        ],
        'Indonesia' => [
            'Kalimantan' => '/Kalimantan|\bBorneo\b|Ko?etai|Kutai|Berau|Kapuas|Sambas|Ketapang/i',
            'Sumatra' => '/Sumatra|Sumatera|Aceh|Atjeh|\bRiau\b|Jambi|Palembang|\bBang?ka\b|Lampung|Bengkulu|Simaloer/i',
            'Java' => '/\bJava\b|\bJawa\b|Bogor|Buitenzorg/i',
        ],
    ];

    /** The sheet's region: a state, island or country name; null when the record does not say. */
    public static function region(?string $country, ?float $latitude, ?float $longitude, ?string $locality): ?string
    {
        $country = trim((string) $country);
        if ($country === 'Unknown or Invalid') {
            return null;
        }

        // OCR often leaves the country empty although the locality says "Malaysia, Sarawak, ...": the
        // Malaysian state names are specific enough to stand on their own
        if ($country === '') {
            $named = array_keys(array_filter(self::TEXT_REGIONS['Malaysia'], fn (string $pattern) => preg_match($pattern, (string) $locality) === 1));

            return count($named) === 1 ? $named[0] : null;
        }

        if ($country === 'Brunei Darussalam') {
            return 'Brunei';
        }

        $texts = self::TEXT_REGIONS[$country] ?? null;
        if ($texts === null) {
            return $country;
        }

        // The locality names exactly one region: that is the answer. Two (a label that mentions both
        // Kelantan and Sabah) or none: the coordinates have to decide, if they say anything.
        $named = array_keys(array_filter($texts, fn (string $pattern) => preg_match($pattern, (string) $locality) === 1));
        if (count($named) === 1) {
            return $named[0];
        }

        if ($latitude === null || $longitude === null || self::isCountryCentroid($latitude, $longitude)) {
            return null;
        }

        return $country === 'Malaysia'
            ? self::malaysianRegion($latitude, $longitude)
            : self::indonesianRegion($latitude, $longitude);
    }

    public static function isCountryCentroid(float $latitude, float $longitude): bool
    {
        return in_array(self::key($latitude, $longitude), self::COUNTRY_CENTROIDS, true);
    }

    /**
     * Coordinate pairs shared by at least MIN_SHARED of the given sheets that lie within TOLERANCE_DEGREES
     * of a country or state / province centroid.
     *
     * @param  iterable<array{latitude: mixed, longitude: mixed}>  $sheets
     * @return array<string, true> keyed by key()
     */
    public static function centroidKeys(iterable $sheets): array
    {
        $counts = [];
        foreach ($sheets as $sheet) {
            if (isset($sheet['latitude'], $sheet['longitude'])) {
                $key = self::key((float) $sheet['latitude'], (float) $sheet['longitude']);
                $counts[$key] = ($counts[$key] ?? 0) + 1;
            }
        }

        $keys = [];
        foreach ($counts as $key => $n) {
            [$latitude, $longitude] = array_map('floatval', explode(',', $key));
            if ($n >= self::MIN_SHARED && self::nearCentroid($latitude, $longitude)) {
                $keys[$key] = true;
            }
        }

        return $keys;
    }

    /**
     * centroidKeys() over the whole mock data set when the file is there (a seeded database holds only a
     * part of it, and sharing is counted over all of it), else over the sheets table.
     *
     * @return array<string, true>
     */
    public static function datasetCentroidKeys(): array
    {
        $file = database_path('data/mock_data/herbarium_sheets.json');

        return self::centroidKeys(
            is_file($file)
                ? json_decode(file_get_contents($file), true) ?? []
                : DB::table('herbarium_sheets')->get(['latitude', 'longitude'])->map(fn ($row) => (array) $row),
        );
    }

    /** @param  array<string, true>  $centroidKeys  from centroidKeys() */
    public static function isApproximate(?float $latitude, ?float $longitude, array $centroidKeys): bool
    {
        return $latitude !== null && $longitude !== null && isset($centroidKeys[self::key($latitude, $longitude)]);
    }

    /** True when the coordinate lies within TOLERANCE_DEGREES (in latitude and in longitude) of a centroid of the list. */
    private static function nearCentroid(float $latitude, float $longitude): bool
    {
        $cellLat = (int) floor($latitude / self::TOLERANCE_DEGREES);
        $cellLon = (int) floor($longitude / self::TOLERANCE_DEGREES);
        foreach ([-1, 0, 1] as $dLat) {
            foreach ([-1, 0, 1] as $dLon) {
                foreach (self::centroids()[($cellLat + $dLat).','.($cellLon + $dLon)] ?? [] as [$lat, $lon]) {
                    if (abs($lat - $latitude) <= self::TOLERANCE_DEGREES && abs($lon - $longitude) <= self::TOLERANCE_DEGREES) {
                        return true;
                    }
                }
            }
        }

        return false;
    }

    /** @return array<string, list<array{0: float, 1: float}>> */
    private static function centroids(): array
    {
        if (self::$grid === null) {
            $file = dirname(__DIR__, 2).'/database/data/centroids/countryref_centroids.json';
            $points = json_decode((string) file_get_contents($file), true)['points'] ?? [];
            self::$grid = [];
            foreach ($points as [$lat, $lon]) {
                $cell = (int) floor($lat / self::TOLERANCE_DEGREES).','.(int) floor($lon / self::TOLERANCE_DEGREES);
                self::$grid[$cell][] = [(float) $lat, (float) $lon];
            }
        }

        return self::$grid;
    }

    public static function key(float $latitude, float $longitude): string
    {
        return round($latitude, 6).','.round($longitude, 6);
    }

    private static function malaysianRegion(float $latitude, float $longitude): string
    {
        if ($longitude < 105) {
            return 'Peninsular Malaysia';
        }

        return $longitude >= 115.6 || ($longitude >= 115.0 && $latitude > 4.9) ? 'Sabah' : 'Sarawak';
    }

    private static function indonesianRegion(float $latitude, float $longitude): string
    {
        return match (true) {
            $longitude >= 108 && $longitude < 119 && $latitude > -4.5 && $latitude < 7.5 => 'Kalimantan',
            $longitude <= 106.5 && $latitude > -6.5 && $latitude < 6 => 'Sumatra',
            $longitude >= 105 && $longitude <= 115 && $latitude < -5.5 => 'Java',
            default => 'Indonesia',
        };
    }
}
