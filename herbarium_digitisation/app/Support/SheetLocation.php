<?php

namespace App\Support;

/**
 * Where a herbarium sheet was collected, as far as its record tells.
 *
 * The GBIF sheets in the mock data carry coordinates that were geocoded from the locality text, not
 * read from a GPS: whenever the gazetteer could not place a locality it fell back to the centroid of
 * the country, state or district. Such a coordinate is shared by many unrelated sheets, which is how
 * isApproximate() spots it. region() reads the locality text first (it names the state or island),
 * and only trusts the coordinates when they are not a country-wide fallback.
 *
 * docs/paper-figure/build_sheet_lists.py applies the same rules in Python to write the figure's sheet
 * lists; tests/Unit/SheetLocationTest.php pins the cases the two must agree on.
 */
class SheetLocation
{
    /** A coordinate pair this many sheets share is a gazetteer centroid, not a collecting site. */
    public const MIN_SHARED = 8;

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
     * Coordinate pairs shared by at least MIN_SHARED of the given sheets.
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

        return array_fill_keys(array_keys(array_filter($counts, fn (int $n) => $n >= self::MIN_SHARED)), true);
    }

    /** @param  array<string, true>  $centroidKeys  from centroidKeys() */
    public static function isApproximate(?float $latitude, ?float $longitude, array $centroidKeys): bool
    {
        return $latitude !== null && $longitude !== null && isset($centroidKeys[self::key($latitude, $longitude)]);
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
