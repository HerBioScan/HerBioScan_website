<?php

use App\Services\GeocodingService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;

uses(Tests\TestCase::class, RefreshDatabase::class);

// ── Pure helper methods ───────────────────────────────────────────────────────

describe('GeocodingService::formatCoords', function () {
    it('rounds to 6 decimal places', function () {
        $svc = new GeocodingService;
        expect($svc->formatCoords(1.123456789, 103.987654321))->toBe('1.123457, 103.987654');
    });

    it('handles negative coordinates', function () {
        $svc = new GeocodingService;
        expect($svc->formatCoords(-33.8688, 151.2093))->toBe('-33.8688, 151.2093');
    });
});

describe('GeocodingService::extractLocality', function () {
    it('returns value for locality key', function () {
        $svc = new GeocodingService;
        expect($svc->extractLocality(['locality' => 'Borneo']))->toBe('Borneo');
    });

    it('returns value for location key', function () {
        $svc = new GeocodingService;
        expect($svc->extractLocality(['location' => 'Sabah']))->toBe('Sabah');
    });

    it('returns value for place key', function () {
        $svc = new GeocodingService;
        expect($svc->extractLocality(['place' => 'Kinabalu']))->toBe('Kinabalu');
    });

    it('prefers locality over location when both present', function () {
        $svc = new GeocodingService;
        expect($svc->extractLocality(['locality' => 'First', 'location' => 'Second']))->toBe('First');
    });

    it('returns null when no recognised key is present', function () {
        $svc = new GeocodingService;
        expect($svc->extractLocality(['region' => 'Asia']))->toBeNull();
    });

    it('returns null when value is empty string', function () {
        $svc = new GeocodingService;
        expect($svc->extractLocality(['locality' => '']))->toBeNull();
    });

    it('returns null for empty array', function () {
        $svc = new GeocodingService;
        expect($svc->extractLocality([]))->toBeNull();
    });
});

describe('GeocodingService::findCoordsKey', function () {
    it('finds coordinates key', function () {
        $svc = new GeocodingService;
        expect($svc->findCoordsKey(['coordinates' => '1.0, 2.0']))->toBe('coordinates');
    });

    it('finds coordinate key', function () {
        $svc = new GeocodingService;
        expect($svc->findCoordsKey(['coordinate' => '']))->toBe('coordinate');
    });

    it('finds lat_long key', function () {
        $svc = new GeocodingService;
        expect($svc->findCoordsKey(['lat_long' => '']))->toBe('lat_long');
    });

    it('finds gps key', function () {
        $svc = new GeocodingService;
        expect($svc->findCoordsKey(['gps' => null]))->toBe('gps');
    });

    it('returns null when no coords key present', function () {
        $svc = new GeocodingService;
        expect($svc->findCoordsKey(['locality' => 'Borneo']))->toBeNull();
    });

    it('returns null for empty array', function () {
        $svc = new GeocodingService;
        expect($svc->findCoordsKey([]))->toBeNull();
    });
});

describe('GeocodingService::isCoordsEmpty', function () {
    it('returns true for null', function () {
        $svc = new GeocodingService;
        expect($svc->isCoordsEmpty(null))->toBeTrue();
    });

    it('returns true for empty string', function () {
        $svc = new GeocodingService;
        expect($svc->isCoordsEmpty(''))->toBeTrue();
    });

    it('returns true for whitespace-only string', function () {
        $svc = new GeocodingService;
        expect($svc->isCoordsEmpty('   '))->toBeTrue();
    });

    it('returns false for non-empty value', function () {
        $svc = new GeocodingService;
        expect($svc->isCoordsEmpty('1.0, 2.0'))->toBeFalse();
    });
});

// ── DB-backed geocode() ───────────────────────────────────────────────────────

describe('GeocodingService::geocode', function () {
    beforeEach(function () {
        $this->svc = new GeocodingService;
    });

    it('returns null when geonames table is empty', function () {
        expect($this->svc->geocode('Kinabalu'))->toBeNull();
    });

    it('finds exact match and returns lat/lon as floats', function () {
        DB::table('geonames')->insert([
            'geoname_id'    => 1,
            'name'          => 'Kinabalu',
            'feature_class' => 'T',
            'country_code'  => 'MY',
            'latitude'      => 6.05,
            'longitude'     => 116.55,
            'population'    => 0,
        ]);

        $result = $this->svc->geocode('Kinabalu', 'MY');

        expect($result)->toBeArray()
            ->and($result['lat'])->toBeFloat()
            ->and($result['lon'])->toBeFloat()
            ->and($result['lat'])->toBe(6.05)
            ->and($result['lon'])->toBe(116.55);
    });

    it('resolves full country name to ISO code', function () {
        DB::table('geonames')->insert([
            'geoname_id'    => 2,
            'name'          => 'Danum Valley',
            'feature_class' => 'V',
            'country_code'  => 'MY',
            'latitude'      => 4.9567,
            'longitude'     => 117.8011,
            'population'    => 0,
        ]);

        $result = $this->svc->geocode('Danum Valley', 'malaysia');

        expect($result)->not->toBeNull()
            ->and($result['lat'])->toBe(4.9567);
    });

    it('falls back to LIKE match when no exact match exists', function () {
        DB::table('geonames')->insert([
            'geoname_id'    => 3,
            'name'          => 'Mount Kinabalu National Park',
            'feature_class' => 'T',
            'country_code'  => 'MY',
            'latitude'      => 6.1,
            'longitude'     => 116.55,
            'population'    => 0,
        ]);

        $result = $this->svc->geocode('Kinabalu', 'MY');

        expect($result)->not->toBeNull()
            ->and($result['lat'])->toBe(6.1);
    });

    it('drops country filter and retries when country-scoped search fails', function () {
        DB::table('geonames')->insert([
            'geoname_id'    => 4,
            'name'          => 'Borneo',
            'feature_class' => 'T',
            'country_code'  => 'ID',
            'latitude'      => 0.9619,
            'longitude'     => 114.5548,
            'population'    => 0,
        ]);

        // Row is ID but we query MY — service should drop country and find it
        $result = $this->svc->geocode('Borneo', 'MY');

        expect($result)->not->toBeNull()
            ->and($result['lat'])->toBe(0.9619);
    });

    it('strips noise prefixes before matching', function () {
        DB::table('geonames')->insert([
            'geoname_id'    => 5,
            'name'          => 'Kinabalu',
            'feature_class' => 'T',
            'country_code'  => 'MY',
            'latitude'      => 6.05,
            'longitude'     => 116.55,
            'population'    => 0,
        ]);

        expect($this->svc->geocode('near Kinabalu', 'MY'))->not->toBeNull();
        expect($this->svc->geocode('vicinity of Kinabalu', 'MY'))->not->toBeNull();
        expect($this->svc->geocode('nr. Kinabalu', 'MY'))->not->toBeNull();
    });

    it('returns null when no match exists anywhere', function () {
        expect($this->svc->geocode('Nonexistent Place XYZ999', 'AU'))->toBeNull();
    });

    it('handles null country without error', function () {
        DB::table('geonames')->insert([
            'geoname_id'    => 6,
            'name'          => 'Taman Negara',
            'feature_class' => 'L',
            'country_code'  => 'MY',
            'latitude'      => 4.3833,
            'longitude'     => 102.3833,
            'population'    => 0,
        ]);

        expect($this->svc->geocode('Taman Negara', null))->not->toBeNull();
    });

    it('handles already-ISO-format country code', function () {
        DB::table('geonames')->insert([
            'geoname_id'    => 7,
            'name'          => 'Sydney',
            'feature_class' => 'P',
            'country_code'  => 'AU',
            'latitude'      => -33.8688,
            'longitude'     => 151.2093,
            'population'    => 5000000,
        ]);

        $result = $this->svc->geocode('Sydney', 'AU');

        expect($result)->not->toBeNull()
            ->and($result['lat'])->toBe(-33.8688);
    });

    it('prefers higher-population row when multiple rows match', function () {
        DB::table('geonames')->insert([
            ['geoname_id' => 8, 'name' => 'Springfield', 'feature_class' => 'P', 'country_code' => 'US', 'latitude' => 39.7998, 'longitude' => -89.65,   'population' => 117000],
            ['geoname_id' => 9, 'name' => 'Springfield', 'feature_class' => 'P', 'country_code' => 'US', 'latitude' => 37.2153, 'longitude' => -93.2982, 'population' => 167000],
        ]);

        $result = $this->svc->geocode('Springfield', 'US');

        expect($result)->not->toBeNull()
            ->and($result['lat'])->toBe(37.2153);
    });
});
