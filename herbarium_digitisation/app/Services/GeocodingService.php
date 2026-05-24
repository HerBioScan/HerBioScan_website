<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class GeocodingService
{
    // Feature classes ordered by relevance for herbarium specimens:
    // T = mountain/hill/rock, V = forest/heath/vegetation,
    // H = stream/lake/water, L = parks/reserves/areas,
    // P = populated place, A = administrative division
    private const FEATURE_CLASS_PRIORITY = ['T', 'V', 'H', 'L', 'P', 'A'];

    private const LOCALITY_KEYS = ['locality', 'location', 'place'];

    private const COORDS_KEYS = ['coordinates', 'coordinate', 'lat_long', 'latitude_longitude', 'gps'];

    private const COUNTRY_CODE_MAP = [
        'brunei'              => 'BN',
        'indonesia'           => 'ID',
        'malaysia'            => 'MY',
        'philippines'         => 'PH',
        'sri lanka'           => 'LK',
        'thailand'            => 'TH',
        'vietnam'             => 'VN',
        'viet nam'            => 'VN',
    ];

    /**
     * Geocode a locality string, optionally narrowed by country name or ISO code.
     * Returns ['lat' => float, 'lon' => float] or null on no match.
     */
    public function geocode(string $locality, ?string $country = null): ?array
    {
        $isoCode = $this->resolveCountryCode($country);

        // Strip noise prefixes common in herbarium labels
        $clean = preg_replace('/^\s*(near|nr\.?|vicinity of|between|above|below|south of|north of|east of|west of)\s+/i', '', trim($locality));

        // Strategy 1: exact name match per feature class
        foreach (self::FEATURE_CLASS_PRIORITY as $class) {
            $row = $this->query($clean, $class, $isoCode, exact: true);
            if ($row) {
                return ['lat' => (float) $row->latitude, 'lon' => (float) $row->longitude];
            }
        }

        // Strategy 2: LIKE match per feature class
        foreach (self::FEATURE_CLASS_PRIORITY as $class) {
            $row = $this->query($clean, $class, $isoCode, exact: false);
            if ($row) {
                return ['lat' => (float) $row->latitude, 'lon' => (float) $row->longitude];
            }
        }

        // Strategy 3: drop country filter and retry exact (locality may cross borders)
        if ($isoCode !== null) {
            foreach (self::FEATURE_CLASS_PRIORITY as $class) {
                $row = $this->query($clean, $class, null, exact: true);
                if ($row) {
                    return ['lat' => (float) $row->latitude, 'lon' => (float) $row->longitude];
                }
            }
        }

        Log::info('GeocodingService: no match', ['locality' => $locality, 'country' => $country]);

        return null;
    }

    /**
     * Format a lat/lon pair as "lat, lon".
     */
    public function formatCoords(float $lat, float $lon): string
    {
        return round($lat, 6) . ', ' . round($lon, 6);
    }

    /**
     * Find the first locality value in an editable_details array using known key aliases.
     */
    public function extractLocality(array $editableDetails): ?string
    {
        foreach (self::LOCALITY_KEYS as $key) {
            if (! empty($editableDetails[$key]) && is_string($editableDetails[$key])) {
                return $editableDetails[$key];
            }
        }

        return null;
    }

    /**
     * Return the first coordinates key present in editable_details, or null if none.
     */
    public function findCoordsKey(array $editableDetails): ?string
    {
        foreach (self::COORDS_KEYS as $key) {
            if (array_key_exists($key, $editableDetails)) {
                return $key;
            }
        }

        return null;
    }

    /**
     * Return true if a coordinates value is effectively empty.
     */
    public function isCoordsEmpty(?string $value): bool
    {
        return $value === null || trim($value) === '';
    }

    // ─── Private helpers ──────────────────────────────────────────────────────

    private function query(string $name, string $featureClass, ?string $isoCode, bool $exact): ?object
    {
        $q = DB::table('geonames')
            ->select('latitude', 'longitude')
            ->where('feature_class', $featureClass)
            ->orderByDesc('population')
            ->limit(1);

        if ($exact) {
            $q->whereRaw('LOWER(name) = ?', [strtolower($name)]);
        } else {
            $q->whereRaw('LOWER(name) LIKE ?', ['%' . strtolower($name) . '%']);
        }

        if ($isoCode !== null) {
            $q->where('country_code', $isoCode);
        }

        return $q->first();
    }

    private function resolveCountryCode(?string $country): ?string
    {
        if ($country === null || trim($country) === '') {
            return null;
        }

        $upper = strtoupper(trim($country));

        // Already a 2-letter ISO code
        if (strlen($upper) === 2 && ctype_alpha($upper)) {
            return $upper;
        }

        return self::COUNTRY_CODE_MAP[strtolower(trim($country))] ?? null;
    }
}
