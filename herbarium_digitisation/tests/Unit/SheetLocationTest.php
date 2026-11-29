<?php

use App\Support\SheetLocation;

it('reads the region from the locality text first, then from the coordinates', function (?string $country, ?float $lat, ?float $lon, ?string $locality, ?string $region) {
    expect(SheetLocation::region($country, $lat, $lon, $locality))->toBe($region);
})->with([
    'a Pahang locality' => ['Malaysia', 4.34027, 101.887025, 'Lipis, Taman Negara, Sg. Tanum Basin, K. Juram., Pahang, Asia, Semenanjung Malaysia', 'Peninsular Malaysia'],
    'Sabah under the Sabah centroid' => ['Malaysia', 5.581778, 117.179279, 'Mt. Silam, Tawau Division, Sabah, Asia, Malaysia Timor', 'Sabah'],
    'Sarawak under the Sarawak centroid' => ['Malaysia', 2.927876, 113.668956, 'Ulu Sg. Belaga, 7th Division., Sarawak', 'Sarawak'],
    'text beats a wrong country-wide coordinate' => ['Malaysia', 3.995139, 102.06181, 'Forest Research Institute, Kepong', 'Peninsular Malaysia'],
    'a country-wide coordinate and no regional text says nothing' => ['Malaysia', 3.995139, 102.06181, 'Malaysia', null],
    'Borneo alone does not pick Sabah or Sarawak' => ['Malaysia', 3.995139, 102.06181, 'Borneo', null],
    'a label naming two regions falls back to the coordinates' => ['Malaysia', 5.39803, 102.076559, 'Kelantan, Gua Musang, beside the river., Sabah, Asia, Malaysia', 'Peninsular Malaysia'],
    'coordinates alone, east of the sea' => ['Malaysia', 1.9, 113.4, 'Bukit Raya', 'Sarawak'],
    'Brunei' => ['Brunei Darussalam', 4.5, 114.5, 'Kuala Belalong', 'Brunei'],
    'Java by text' => ['Indonesia', 0.111569, 113.319607, 'Java', 'Java'],
    'Kalimantan by coordinates' => ['Indonesia', -2.0, 110.0, 'Sungai X', 'Kalimantan'],
    'any other country is its own region' => ['Thailand', 18.7, 98.7, 'Chiang Mai', 'Thailand'],
    'no country, no region' => [null, 1.0, 1.0, 'Somewhere', null],
    'no country but a Malaysian state in the text' => [null, null, null, 'Malaysia, Sarawak, Sematan, Seematan', 'Sarawak'],
]);

it('calls a coordinate pair shared by eight or more sheets a centroid', function () {
    $sheets = array_merge(
        array_fill(0, SheetLocation::MIN_SHARED, ['latitude' => 5.581778, 'longitude' => 117.179279]),
        array_fill(0, SheetLocation::MIN_SHARED - 1, ['latitude' => 4.34027, 'longitude' => 101.887025]),
        [['latitude' => null, 'longitude' => null]],
    );
    $centroids = SheetLocation::centroidKeys($sheets);

    expect(SheetLocation::isApproximate(5.581778, 117.179279, $centroids))->toBeTrue()
        ->and(SheetLocation::isApproximate(4.34027, 101.887025, $centroids))->toBeFalse()
        ->and(SheetLocation::isApproximate(null, null, $centroids))->toBeFalse();
});
