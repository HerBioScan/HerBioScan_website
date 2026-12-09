<?php

use App\Models\ExtractJob;
use App\Models\ExtractJobImage;
use App\Models\HerbariumSheets;
use App\Models\PlantMeasurement;
use App\Models\PlantSpecies;
use App\Models\User;

/**
 * A sheet of $plant collected on $collected (null: undated), with one component per entry of $leaves:
 * ['area' => cmÂ², 'class' => leaf_whole|leaf_partial, 'status' => ..., 'no_measurement' => true].
 */
function trSheet(PlantSpecies $plant, array $leaves, ?string $collected): HerbariumSheets
{
    static $n = 0;
    $n++;
    $job = ExtractJob::create(['external_job_id' => "job-tr-{$n}", 'job_name' => 'tr', 'status' => 'completed']);
    $image = ExtractJobImage::create([
        'job_id' => $job->job_id, 'original_filename' => "tr{$n}.jpg", 'stored_path' => "tr{$n}.jpg", 'accepted_for_submission' => true,
        'px_per_cm' => 10, 'analysis_width' => 1000, 'analysis_height' => 1400,
    ]);
    $sheet = HerbariumSheets::create([
        'plant_id' => $plant->plant_id, 'source_image_id' => $image->image_id, 'country' => 'Malaysia',
        'locality' => "Locality {$n}", 'collection_date' => $collected,
    ]);

    foreach ($leaves as $i => $leaf) {
        $name = "tr{$n}__leaf_{$i}";
        $image->components()->create([
            'class_id' => 0, 'class_name' => $leaf['class'] ?? 'leaf_whole', 'leaf_name' => $name,
            'polygon' => [[100, 100], [200, 100], [200, 300], [100, 300]],
            'area_cm2' => $leaf['area'], 'perimeter_cm' => 1, 'aspect_ratio' => 2,
            'status' => $leaf['status'] ?? 'confirmed', 'source' => 'model',
        ]);
        if (empty($leaf['no_measurement'])) {
            PlantMeasurement::create([
                'job_id' => $job->job_id, 'component_name' => $name, 'component_type' => $leaf['class'] ?? 'leaf_whole',
                'area' => $leaf['area'], 'perimeter' => $leaf['area'] * 2, 'aspect_ratio' => '2.0',
            ]);
        }
    }

    return $sheet;
}

function trend(string $query, PlantSpecies $plant): array
{
    $page = test()->actingAs(User::factory()->create())->get("/species/{$plant->plant_id}{$query}");
    $page->assertOk();

    return $page->inertiaProps('leafTrend');
}

beforeEach(function () {
    $this->withoutVite();
    $this->plant = PlantSpecies::create(['scientific_name' => 'Dipterocarpus alatus']);
});

it('averages each sheet, splits the sheets at 2000 and averages each period over its sheets', function () {
    trSheet($this->plant, [['area' => 20], ['area' => 30], ['area' => 40]], '1930-03-15'); // sheet mean 30
    trSheet($this->plant, [['area' => 10]], '1990-01-01');                                  // sheet mean 10
    trSheet($this->plant, [['area' => 14], ['area' => 16]], '2024-01-01');                // sheet mean 15
    trSheet($this->plant, [['area' => 99]], null);                                         // undated
    // partial and unmeasured leaves only: not a point
    trSheet($this->plant, [['area' => 500, 'class' => 'leaf_partial'], ['area' => 1, 'no_measurement' => true]], '2024-06-01');

    $t = trend('', $this->plant);

    expect($t['split'])->toBe(2000)
        ->and($t['undated'])->toBe(1);

    [$historical, $recent] = $t['periods'];
    // (30 + 10) / 2 = 20, not the leaf mean (20+30+40+10)/4 = 25: every sheet counts once
    expect($historical)->toEqual(['key' => 'historical', 'from' => 1930, 'to' => 1990, 'sheets' => 2, 'leaves' => 4, 'avg_area' => 20])
        ->and($recent)->toEqual(['key' => 'recent', 'from' => 2024, 'to' => 2024, 'sheets' => 1, 'leaves' => 2, 'avg_area' => 15])
        ->and($t['change'])->toEqual(['area' => -5, 'area_pct' => -25]);

    expect($t['sheets'])->toHaveCount(3)
        ->and($t['sheets'][0])->toMatchArray(['collected' => '1930-03-15', 'year' => 1930, 'leaves' => 3, 'avg_area' => 30.0, 'avg_perimeter' => 60.0])
        ->and($t['sheets'][0])->not->toHaveKey('exact_area');
});

it('averages a period over the unrounded sheet means', function () {
    trSheet($this->plant, [['area' => 18.53]], '1962-04-01');
    trSheet($this->plant, [['area' => 27.2]], '1997-07-30');
    trSheet($this->plant, [['area' => 18.21]], '2023-06-06');

    $t = trend('', $this->plant);
    expect($t['periods'][0]['avg_area'])->toEqual(22.87)
        ->and($t['change']['area_pct'])->toEqual(-20.4);
});

it('takes the cutoff from trend_split', function () {
    trSheet($this->plant, [['area' => 10]], '1930-01-01');
    trSheet($this->plant, [['area' => 30]], '1990-01-01');

    $t = trend('?trend_split=1960', $this->plant);
    expect($t['split'])->toBe(1960)
        ->and($t['change'])->toMatchArray(['area' => 20, 'area_pct' => 200]);
});

it('falls back to the midpoint year when 2000 leaves one period empty', function () {
    trSheet($this->plant, [['area' => 10]], '1947-01-01');
    trSheet($this->plant, [['area' => 12]], '1957-01-01');

    $t = trend('', $this->plant);
    expect($t['split'])->toBe(1952)
        ->and($t['periods'][0]['from'])->toBe(1947)
        ->and($t['periods'][1]['from'])->toBe(1957);
});

it('has no split with fewer than two collection years', function () {
    trSheet($this->plant, [['area' => 10], ['area' => 12]], '1951-01-01');

    expect(trend('', $this->plant))->toMatchArray(['split' => null, 'periods' => [], 'change' => null]);
});

it('skips missing areas and perimeters instead of averaging them as zero', function () {
    trSheet($this->plant, [['area' => 20], ['area' => 30], ['area' => 99]], '1930-01-01');
    trSheet($this->plant, [['area' => 40]], '2020-01-01');
    trSheet($this->plant, [['area' => 77]], '2021-01-01'); // no area at all: not a point
    PlantMeasurement::whereIn('area', [99, 77])->update(['area' => null]);
    PlantMeasurement::whereIn('area', [30, 40])->update(['perimeter' => null]);

    $t = trend('', $this->plant);

    expect($t['sheets'])->toHaveCount(2)
        ->and($t['sheets'][0])->toMatchArray(['leaves' => 2, 'avg_area' => 25.0, 'avg_perimeter' => 40.0])
        ->and($t['sheets'][1]['avg_perimeter'])->toBeNull()
        ->and($t['periods'][1]['avg_area'])->toEqual(40);
});

it('keeps only reviewed leaves with verified=1', function () {
    trSheet($this->plant, [['area' => 10, 'status' => 'pending'], ['area' => 20]], '1930-01-01');
    trSheet($this->plant, [['area' => 30, 'status' => 'edited']], '2020-01-01');

    $t = trend('?verified=1', $this->plant);
    expect($t['periods'][0]['leaves'])->toBe(1)
        ->and($t['periods'][0]['avg_area'])->toEqual(20);
});
