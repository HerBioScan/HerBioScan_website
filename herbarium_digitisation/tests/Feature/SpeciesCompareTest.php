<?php

use App\Models\ExtractJob;
use App\Models\ExtractJobImage;
use App\Models\HerbariumSheets;
use App\Models\PlantMeasurement;
use App\Models\PlantSpecies;
use App\Models\SpeciesAttribute;
use App\Models\User;
use Illuminate\Testing\TestResponse;

/**
 * A sheet of $plant in $region with one whole leaf per entry of $areas (cm², measured, outline = mask).
 * $status is the review status of its leaves.
 */
function cpSheet(PlantSpecies $plant, ?string $region, array $areas, string $status = 'confirmed'): HerbariumSheets
{
    static $n = 0;
    $n++;
    $job = ExtractJob::create(['external_job_id' => "job-cp-{$n}", 'job_name' => 'cp', 'status' => 'completed']);
    $image = ExtractJobImage::create([
        'job_id' => $job->job_id, 'original_filename' => "cp{$n}.jpg", 'stored_path' => "cp{$n}.jpg", 'accepted_for_submission' => true,
        'px_per_cm' => 10, 'analysis_width' => 1000, 'analysis_height' => 1400,
    ]);
    $sheet = HerbariumSheets::create([
        'plant_id' => $plant->plant_id, 'source_image_id' => $image->image_id, 'country' => 'Malaysia', 'region' => $region,
        'locality' => "Locality {$n}", 'collection_date' => '1962-05-01', 'collector_name' => 'A. Collector',
    ]);
    foreach ($areas as $i => $area) {
        $name = "cp{$n}__leaf_{$i}";
        $image->components()->create([
            'class_id' => 0, 'class_name' => 'leaf_whole', 'leaf_name' => $name, 'polygon' => [[100, 100], [200, 100], [200, 300], [100, 300]],
            'area_cm2' => $area, 'perimeter_cm' => 1, 'aspect_ratio' => 9.9, 'status' => $status, 'source' => 'model',
        ]);
        PlantMeasurement::create([
            'job_id' => $job->job_id, 'component_name' => $name, 'component_type' => 'leaf_whole',
            'area' => $area, 'perimeter' => $area * 2, 'aspect_ratio' => '2.5',
        ]);
    }

    return $sheet;
}

function cpGet(string $query): TestResponse
{
    return test()->actingAs(User::factory()->create())->get("/species/compare{$query}");
}

beforeEach(function () {
    $this->withoutVite();
    $this->a = PlantSpecies::create(['scientific_name' => 'Dipterocarpus oblongifolius']);
    $this->b = PlantSpecies::create(['scientific_name' => 'Dipterocarpus confertus']);
    // a: Sarawak 10 + 20 on two sheets, Peninsular Malaysia 90; b: Sabah 40, Sarawak 50
    cpSheet($this->a, 'Sarawak', [10, 20]);
    cpSheet($this->a, 'Sarawak', [30]);
    cpSheet($this->a, 'Peninsular Malaysia', [90]);
    cpSheet($this->b, 'Sabah', [40]);
    cpSheet($this->b, 'Sarawak', [50]);
});

it('compares two species by their mask-based whole-leaf statistics, with n leaves and n sheets', function () {
    config(['features.species_descriptions' => false]);
    $props = cpGet("?a={$this->a->plant_id}&b={$this->b->plant_id}")->assertOk()->inertiaProps();

    expect($props['problem'])->toBeNull()
        ->and($props['cards'][0]['scientific_name'])->toBe('Dipterocarpus oblongifolius')
        ->and($props['cards'][0]['stats'])->toMatchArray(['leaves' => 4, 'sheets' => 3, 'avg_area' => 37.5, 'min_area' => 10.0, 'max_area' => 90.0])
        ->and($props['cards'][0]['stats']['sd_area'])->toBe(35.94)
        ->and($props['cards'][1]['stats'])->toMatchArray(['leaves' => 2, 'sheets' => 2, 'avg_area' => 45.0])
        ->and($props['descriptions'])->toBeNull(); // flag off: the data is not even sent
});

it('restricts both species to the given regions and lists every region with each species\' count', function () {
    $props = cpGet("?a={$this->a->plant_id}&b={$this->b->plant_id}&region[]=Sarawak&region[]=Sabah")->assertOk()->inertiaProps();

    expect($props['cards'][0]['stats'])->toMatchArray(['leaves' => 3, 'sheets' => 2, 'avg_area' => 20.0])
        ->and($props['cards'][1]['stats'])->toMatchArray(['leaves' => 2, 'avg_area' => 45.0])
        ->and($props['regions'])->toBe(['Sarawak', 'Sabah'])
        ->and($props['regionOptions'])->toBe([
            ['value' => 'Sarawak', 'leaves' => [3, 1]],
            ['value' => 'Peninsular Malaysia', 'leaves' => [1, 0]],
            ['value' => 'Sabah', 'leaves' => [0, 1]],
        ]);
});

it('keeps only confirmed and edited leaves with ?verified=1', function () {
    cpSheet($this->b, 'Sarawak', [60], 'pending');

    $all = cpGet("?a={$this->a->plant_id}&b={$this->b->plant_id}")->inertiaProps();
    $verified = cpGet("?a={$this->a->plant_id}&b={$this->b->plant_id}&verified=1")->inertiaProps();

    expect($all['cards'][1]['stats']['leaves'])->toBe(3)
        ->and($verified['cards'][1]['stats']['leaves'])->toBe(2)
        ->and($verified['verifiedOnly'])->toBeTrue();
});

it('picks up to four cutouts per species, one per sheet, nearest the median area', function () {
    foreach ([12, 14, 16, 18] as $area) {
        cpSheet($this->a, 'Sarawak', [$area, 500]); // two leaves on a sheet: only one may be shown
    }
    $leaves = cpGet("?a={$this->a->plant_id}&b={$this->b->plant_id}")->inertiaProps()['cards'][0]['leaves'];

    expect($leaves)->toHaveCount(4)
        ->and(collect($leaves)->pluck('sheet_id')->unique())->toHaveCount(4)
        ->and(collect($leaves)->pluck('area_cm2')->all())->toBe(collect($leaves)->pluck('area_cm2')->sortDesc()->values()->all())
        ->and($leaves[0])->toHaveKeys(['polygon', 'image_url', 'px_per_cm', 'frame_width']);
});

it('has no cutout for a leaf whose outline is only a fragment of the measured mask', function () {
    $other = PlantSpecies::create(['scientific_name' => 'Dipterocarpus alatus']);
    $fragment = cpSheet($other, 'Sarawak', [80]);
    $fragment->sourceImage->components()->update(['area_cm2' => 20]); // outline a quarter of the mask

    $props = cpGet("?a={$other->plant_id}&b={$this->b->plant_id}")->inertiaProps();

    expect($props['cards'][0]['stats']['leaves'])->toBe(1) // still counted in the statistics
        ->and($props['cards'][0]['leaves'])->toBe([]);
});

it('gives a species without measurements an empty card, not an error', function () {
    $empty = PlantSpecies::create(['scientific_name' => 'Dipterocarpus retusus']);
    $props = cpGet("?a={$this->a->plant_id}&b={$empty->plant_id}")->assertOk()->inertiaProps();

    expect($props['problem'])->toBeNull()
        ->and($props['cards'][1]['stats'])->toMatchArray(['leaves' => 0, 'sheets' => 0])
        ->and($props['cards'][1]['stats'])->not->toHaveKey('avg_area')
        ->and($props['cards'][1]['leaves'])->toBe([])
        ->and($props['cards'][0]['stats']['leaves'])->toBe(4);
});

it('reports an unknown id and shows the other species', function () {
    $props = cpGet("?a={$this->a->plant_id}&b=999999")->assertOk()->inertiaProps();

    expect($props['problem'])->toBe('unknown')
        ->and($props['cards'][0]['plant_id'])->toBe($this->a->plant_id)
        ->and($props['cards'][1])->toBeNull();
    expect(cpGet('?a=abc&b=-1')->assertOk()->inertiaProps())->toMatchArray(['a' => null, 'b' => null, 'problem' => null, 'cards' => [null, null]]);
});

it('refuses to compare a species with itself', function () {
    $props = cpGet("?a={$this->a->plant_id}&b={$this->a->plant_id}")->assertOk()->inertiaProps();

    expect($props['problem'])->toBe('same')->and($props['cards'])->toBe([null, null]);
});

it('lists every species for the selector', function () {
    $names = collect(cpGet('')->assertOk()->inertiaProps('species'))->pluck('scientific_name')->all();

    expect($names)->toBe(['Dipterocarpus confertus', 'Dipterocarpus oblongifolius']);
});

it('is behind login', function () {
    $this->get('/species/compare')->assertRedirect('/login');
});

it('sends the species descriptions only when the flag is on, with "not recorded" and differing characters', function () {
    config(['features.species_descriptions' => true]);
    $apex = fn (string $v) => SpeciesAttribute::create(['name' => "leaf apex {$v}", 'category' => 'leaf apex']);
    $margin = SpeciesAttribute::create(['name' => 'leaf margin undulate', 'category' => 'leaf margin']);
    SpeciesAttribute::create(['name' => 'petiole stout', 'category' => 'petiole']);
    $acute = $apex('acute');
    $obtuse = $apex('obtuse');
    $this->a->traits()->attach([$acute->attribute_id, $margin->attribute_id]);
    $this->b->traits()->attach([$obtuse->attribute_id, $margin->attribute_id]);

    $rows = collect(cpGet("?a={$this->a->plant_id}&b={$this->b->plant_id}")->inertiaProps('descriptions'))->keyBy('category');

    expect($rows['leaf apex'])->toMatchArray(['values' => [['acute'], ['obtuse']], 'differs' => true])
        ->and($rows['leaf margin'])->toMatchArray(['values' => [['undulate'], ['undulate']], 'differs' => false])
        ->and($rows['petiole'])->toMatchArray(['values' => [[], []], 'differs' => false]) // a row, not hidden
        ->and($rows->keys()->all())->toBe(['leaf margin', 'petiole', 'leaf apex']); // vocabulary (attribute_id) order
});
