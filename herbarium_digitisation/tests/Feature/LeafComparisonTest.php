<?php

use App\Models\ExtractJob;
use App\Models\ExtractJobImage;
use App\Models\HerbariumSheets;
use App\Models\PlantMeasurement;
use App\Models\PlantSpecies;
use App\Models\User;
use App\Services\PlantMeasurementAggregationService;

/**
 * A sheet of $plant (its own job and image, scale 10 px/cm, frame 1000 x 1400) in $country / $region,
 * with one component per entry of $leaves: ['area' => cm² (the measurement, perimeter twice that),
 * 'class' => leaf_whole|leaf_partial, 'status' => pending|confirmed|edited|deleted, 'ratio' => ..,
 * 'outline' => the polygon's own area when it differs from the measurement, 'no_measurement' => true
 * for a leaf Herbascan wrote no measurement for].
 */
function cmpSheet(PlantSpecies $plant, ?string $country, array $leaves, ?string $region = null, ?ExtractJob $job = null): HerbariumSheets
{
    static $n = 0;
    $n++;
    $job ??= ExtractJob::create(['external_job_id' => "job-cmp-{$n}", 'job_name' => 'cmp', 'status' => 'completed']);
    $image = ExtractJobImage::create([
        'job_id' => $job->job_id, 'original_filename' => "cmp{$n}.jpg", 'stored_path' => "cmp{$n}.jpg", 'accepted_for_submission' => true,
        'px_per_cm' => 10, 'analysis_width' => 1000, 'analysis_height' => 1400,
    ]);
    $sheet = HerbariumSheets::create([
        'plant_id' => $plant->plant_id, 'source_image_id' => $image->image_id, 'country' => $country, 'region' => $region,
        'locality' => "Locality {$n}", 'collection_date' => '1962-05-01', 'collector_name' => 'A. Collector',
    ]);

    foreach ($leaves as $i => $leaf) {
        $name = "cmp{$n}__leaf_{$i}";
        // the outline's own geometry deliberately differs from the measurement unless the test says otherwise
        $image->components()->create([
            'class_id' => 0, 'class_name' => $leaf['class'] ?? 'leaf_whole', 'leaf_name' => $name,
            'polygon' => [[100, 100], [200, 100], [200, 300], [100, 300]],
            'area_cm2' => $leaf['outline'] ?? $leaf['area'] * 0.5, 'perimeter_cm' => 1, 'aspect_ratio' => 9.9,
            'status' => $leaf['status'] ?? 'confirmed', 'source' => 'model',
        ]);
        if (empty($leaf['no_measurement'])) {
            PlantMeasurement::create([
                'job_id' => $job->job_id, 'component_name' => $name, 'component_type' => $leaf['class'] ?? 'leaf_whole',
                'area' => $leaf['area'], 'perimeter' => $leaf['area'] * 2, 'aspect_ratio' => (string) ($leaf['ratio'] ?? 2.0),
            ]);
        }
    }

    return $sheet;
}

function comparison(string $query, PlantSpecies $plant): array
{
    $page = test()->actingAs(User::factory()->create())->get("/species/{$plant->plant_id}{$query}");
    $page->assertOk();

    return $page->inertiaProps('leafComparison');
}

beforeEach(function () {
    $this->withoutVite();
    $this->plant = PlantSpecies::create(['scientific_name' => 'Dipterocarpus borneensis']);
    // Malaysia: 3 whole leaves on 2 sheets; Indonesia: 1 whole leaf; Thailand: 1 whole leaf
    cmpSheet($this->plant, 'Malaysia', [['area' => 10], ['area' => 20]]);
    cmpSheet($this->plant, 'Malaysia', [['area' => 30]]);
    cmpSheet($this->plant, 'Indonesia', [['area' => 15]]);
    cmpSheet($this->plant, 'Thailand', [['area' => 99]]);
});

it('compares the two countries with most whole leaves by default and computes their statistics', function () {
    $c = comparison('', $this->plant);

    expect($c['by'])->toBe('country')
        ->and($c['selected'])->toBe(['Malaysia', 'Indonesia']) // Thailand and Indonesia tie on 1 leaf: first seen wins
        ->and($c['options']['country'][0])->toBe(['value' => 'Malaysia', 'leaves' => 3, 'sheets' => 2]);

    $malaysia = $c['groups'][0];
    expect($malaysia['value'])->toBe('Malaysia')
        ->and($malaysia['stats']['leaves'])->toBe(3)
        ->and($malaysia['stats']['sheets'])->toBe(2)
        ->and($malaysia['stats']['avg_area'])->toEqual(20)
        ->and($malaysia['stats']['sd_area'])->toEqual(10)
        ->and($malaysia['stats']['min_area'])->toEqual(10)
        ->and($malaysia['stats']['max_area'])->toEqual(30)
        ->and($malaysia['stats']['avg_perimeter'])->toEqual(40)
        ->and($malaysia['stats']['avg_aspect_ratio'])->toEqual(2);

    // a group of one leaf has a mean but no SD
    expect($c['groups'][1]['stats']['sd_area'])->toBeNull();
});

it('returns one record per whole leaf with its polygon, scale and sheet details, largest first', function () {
    $leaves = comparison('?compare[]=Malaysia', $this->plant)['groups'][0]['leaves'];

    expect(array_column($leaves, 'area_cm2'))->toEqual([30, 20, 10])
        ->and($leaves[0])->toMatchArray([
            'component_type' => 'leaf_whole', 'country' => 'Malaysia', 'region' => null, 'collection_year' => 1962,
            'perimeter_cm' => 60.0, 'aspect_ratio' => 2.0, 'review_status' => 'confirmed',
            'polygon' => [[100, 100], [200, 100], [200, 300], [100, 300]],
            'frame_width' => 1000, 'frame_height' => 1400, 'px_per_cm' => 10.0,
        ])
        ->and($leaves[0]['sheet_id'])->toBeInt()
        ->and($leaves[0]['locality'])->toStartWith('Locality')
        ->and($leaves[0]['image_url'])->toMatch('#^/api/segmentation-review/job-cmp-\d+/images/\d+/image$#');
});

it('takes the groups from compare[] (two at most, in the given order) and shows an empty group for a value with no leaves', function () {
    $c = comparison('?compare[]=Thailand&compare[]=Malaysia&compare[]=Indonesia', $this->plant);
    expect(array_column($c['groups'], 'value'))->toBe(['Thailand', 'Malaysia']);

    $c = comparison('?compare[]=Atlantis&compare[]=Malaysia', $this->plant);
    expect($c['groups'][0]['value'])->toBe('Atlantis')
        ->and($c['groups'][0]['leaves'])->toBe([])
        ->and($c['groups'][0]['stats']['leaves'])->toBe(0)
        ->and($c['groups'][1]['stats']['leaves'])->toBe(3);
});

it('compares by region when the sheets carry one, and offers no regions when none does', function () {
    expect(comparison('?compare_by=region', $this->plant))->toMatchArray(['by' => 'region', 'selected' => [], 'groups' => []])
        ->and(comparison('', $this->plant)['options']['region'])->toBe([]);

    cmpSheet($this->plant, 'Malaysia', [['area' => 40], ['area' => 50]], 'Sarawak');
    cmpSheet($this->plant, 'Malaysia', [['area' => 60]], 'Pahang');

    $c = comparison('?compare_by=region&compare[]=Sarawak&compare[]=Pahang', $this->plant);
    expect(array_column($c['options']['region'], 'value'))->toBe(['Sarawak', 'Pahang'])
        ->and($c['groups'][0]['stats']['avg_area'])->toEqual(45)
        ->and($c['groups'][1]['stats']['avg_area'])->toEqual(60)
        ->and($c['groups'][0]['leaves'][0]['region'])->toBe('Sarawak');
});

it('counts partial leaves and deleted ones out: partial leaves are only listed with ?partial=1 and never averaged', function () {
    cmpSheet($this->plant, 'Indonesia', [['area' => 500, 'class' => 'leaf_partial'], ['area' => 700, 'status' => 'deleted']]);

    $c = comparison('?compare[]=Indonesia', $this->plant);
    expect($c['groups'][0]['stats'])->toMatchArray(['leaves' => 1, 'sheets' => 1, 'partial_leaves' => 0])
        ->and($c['groups'][0]['leaves'])->toHaveCount(1);

    $c = comparison('?compare[]=Indonesia&partial=1', $this->plant);
    expect($c['partial'])->toBeTrue()
        ->and($c['groups'][0]['stats'])->toMatchArray(['leaves' => 1, 'sheets' => 1, 'partial_leaves' => 1])
        ->and($c['groups'][0]['stats']['avg_area'])->toEqual(15)
        ->and(array_column($c['groups'][0]['leaves'], 'component_type'))->toBe(['leaf_partial', 'leaf_whole']);
});

it('keeps only confirmed and edited leaves with ?verified=1', function () {
    cmpSheet($this->plant, 'Indonesia', [['area' => 25, 'status' => 'edited'], ['area' => 1000, 'status' => 'pending']]);

    $all = comparison('?compare[]=Indonesia', $this->plant)['groups'][0];
    $verified = comparison('?compare[]=Indonesia&verified=1', $this->plant)['groups'][0];

    expect($all['stats']['leaves'])->toBe(3)
        ->and($verified['stats']['leaves'])->toBe(2) // the confirmed 15 and the edited 25
        ->and($verified['stats']['avg_area'])->toEqual(20)
        ->and(array_column($verified['leaves'], 'review_status'))->toEqualCanonicalizing(['confirmed', 'edited']);
});

it('only lists leaves of this species', function () {
    $other = PlantSpecies::create(['scientific_name' => 'Dipterocarpus alatus']);
    cmpSheet($other, 'Malaysia', [['area' => 1]]);

    expect(comparison('?compare[]=Malaysia', $this->plant)['groups'][0]['stats']['leaves'])->toBe(3)
        ->and(comparison('', $other)['groups'][0]['stats']['leaves'])->toBe(1);
});

it('has an empty comparison for a species without segmented leaves', function () {
    $empty = PlantSpecies::create(['scientific_name' => 'Dipterocarpus retusus']);

    expect(comparison('', $empty))->toMatchArray(['selected' => [], 'groups' => []])
        ->and(comparison('', $empty)['options'])->toBe(['country' => [], 'region' => []]);
});

it('assigns the leaves of a multi-image job to the sheet of their own image', function () {
    $job = ExtractJob::create(['external_job_id' => 'job-cmp-multi', 'job_name' => 'multi', 'status' => 'completed']);
    $a = cmpSheet($this->plant, 'Laos', [['area' => 11]], null, $job);
    $b = cmpSheet($this->plant, 'Vietnam', [['area' => 22]], null, $job);
    $leaves = array_merge(...array_column(comparison('?compare[]=Laos&compare[]=Vietnam', $this->plant)['groups'], 'leaves'));
    expect(array_column($leaves, 'sheet_id'))->toBe([$a->sheet_id, $b->sheet_id]);

    // and so do the species averages: the second leaf is not credited to the first sheet
    $bySheet = (new PlantMeasurementAggregationService)->averagesBySheetIds([$a->sheet_id, $b->sheet_id]);
    expect($bySheet[$a->sheet_id]['leaf_whole']['avg_area'])->toEqual(11)
        ->and($bySheet[$b->sheet_id]['leaf_whole']['avg_area'])->toEqual(22);
});

// --- Panel B: region is the grouping, country the secondary filter

it('groups by region by default once any sheet has one, and compares two regions of one country', function () {
    $plant = PlantSpecies::create(['scientific_name' => 'Dipterocarpus oblongifolius']);
    cmpSheet($plant, 'Malaysia', [['area' => 10], ['area' => 20]], 'Peninsular Malaysia');
    cmpSheet($plant, 'Malaysia', [['area' => 30], ['area' => 40]], 'Sarawak');
    cmpSheet($plant, 'Malaysia', [['area' => 50]], 'Sarawak');
    cmpSheet($plant, 'Malaysia', [['area' => 70]], 'Sabah');

    $c = comparison('?country=Malaysia', $plant);

    expect($c['by'])->toBe('region')
        ->and($c['country'])->toBe('Malaysia')
        ->and($c['selected'])->toBe(['Sarawak', 'Peninsular Malaysia']) // 3 whole leaves, then 2 (Sabah has 1)
        ->and(array_column($c['options']['region'], 'value'))->toBe(['Sarawak', 'Peninsular Malaysia', 'Sabah']);

    [$sarawak, $peninsula] = $c['groups'];
    expect($sarawak['stats'])->toMatchArray(['leaves' => 3, 'sheets' => 2])
        ->and($sarawak['stats']['avg_area'])->toEqual(40)
        ->and($peninsula['stats'])->toMatchArray(['leaves' => 2, 'sheets' => 1])
        ->and($peninsula['stats']['avg_area'])->toEqual(15);

    // the explicit URL of the figure
    $c = comparison('?compare_by=region&country=Malaysia&compare[]=Peninsular Malaysia&compare[]=Sarawak', $plant);
    expect(array_column($c['groups'], 'value'))->toBe(['Peninsular Malaysia', 'Sarawak'])
        ->and(array_unique(array_column($c['groups'][1]['leaves'], 'region')))->toBe(['Sarawak']);
});

it('the country filter keeps only that country\'s leaves, in the statistics, the cards and the region choices', function () {
    $plant = PlantSpecies::create(['scientific_name' => 'Dipterocarpus oblongifolius']);
    cmpSheet($plant, 'Malaysia', [['area' => 10]], 'Sarawak');
    cmpSheet($plant, 'Indonesia', [['area' => 1000]], 'Sarawak'); // another country that happens to share a region name
    cmpSheet($plant, 'Singapore', [['area' => 2000]], 'Singapore');

    $all = comparison('?compare[]=Sarawak', $plant);
    $malaysia = comparison('?country=Malaysia&compare[]=Sarawak', $plant);

    expect($all['groups'][0]['stats']['leaves'])->toBe(2)
        ->and($malaysia['groups'][0]['stats']['leaves'])->toBe(1)
        ->and($malaysia['groups'][0]['stats']['avg_area'])->toEqual(10)
        ->and(array_column($malaysia['groups'][0]['leaves'], 'country'))->toBe(['Malaysia'])
        ->and(array_column($malaysia['options']['region'], 'value'))->toBe(['Sarawak'])
        // the country choices are always all of them, so the filter can be switched
        ->and(array_column($malaysia['options']['country'], 'value'))->toEqualCanonicalizing(['Malaysia', 'Indonesia', 'Singapore']);

    // a country with no leaves gives empty groups rather than an error
    expect(comparison('?country=Atlantis', $plant)['groups'])->toBe([]);
});

it('shows each leaf with its own sheet\'s region, locality and id, and counts leaves and sheets per group correctly', function () {
    $plant = PlantSpecies::create(['scientific_name' => 'Dipterocarpus oblongifolius']);
    // one job of three sheet images, as the figure's batch upload makes
    $job = ExtractJob::create(['external_job_id' => 'job-cmp-batch', 'job_name' => 'batch', 'status' => 'completed']);
    $a = cmpSheet($plant, 'Malaysia', [['area' => 10], ['area' => 20]], 'Peninsular Malaysia', $job);
    $b = cmpSheet($plant, 'Malaysia', [['area' => 30]], 'Sarawak', $job);
    $c = cmpSheet($plant, 'Malaysia', [['area' => 40]], 'Sarawak', $job);

    $groups = comparison('?compare_by=region&compare[]=Peninsular Malaysia&compare[]=Sarawak', $plant)['groups'];
    [$peninsula, $sarawak] = $groups;

    expect($peninsula['stats'])->toMatchArray(['leaves' => 2, 'sheets' => 1])
        ->and($sarawak['stats'])->toMatchArray(['leaves' => 2, 'sheets' => 2])
        ->and(array_unique(array_column($peninsula['leaves'], 'sheet_id')))->toBe([$a->sheet_id])
        ->and(array_column($sarawak['leaves'], 'sheet_id'))->toBe([$c->sheet_id, $b->sheet_id]) // largest leaf first
        ->and(array_column($sarawak['leaves'], 'locality'))->toBe([$c->locality, $b->locality])
        ->and(array_unique(array_column($sarawak['leaves'], 'region')))->toBe(['Sarawak']);
});

// --- the numbers are Herbascan's mask-based measurements, not the outline's geometry

it('shows and counts the plant_measurements values of each leaf; the polygon only draws it', function () {
    $plant = PlantSpecies::create(['scientific_name' => 'Dipterocarpus oblongifolius']);
    // the outline of the second leaf covers only a fifth of its measured area (a leaf split by a tape strip)
    cmpSheet($plant, 'Malaysia', [['area' => 10], ['area' => 20, 'outline' => 4, 'ratio' => 3.0]], 'Sarawak');
    cmpSheet($plant, 'Malaysia', [['area' => 30]], 'Sarawak');

    $group = comparison('?compare_by=region&compare[]=Sarawak', $plant)['groups'][0];

    expect(array_column($group['leaves'], 'area_cm2'))->toEqual([30, 20, 10])
        ->and(array_column($group['leaves'], 'perimeter_cm'))->toEqual([60, 40, 20])
        ->and($group['leaves'][1]['aspect_ratio'])->toEqual(3.0)
        ->and($group['stats'])->toMatchArray(['leaves' => 3, 'sheets' => 2, 'unmeasured' => 0])
        ->and($group['stats']['avg_area'])->toEqual(20)
        ->and($group['stats']['sd_area'])->toEqual(10)
        ->and($group['stats']['avg_perimeter'])->toEqual(40)
        // measured area over outline area: 20 / 4, the mark that the drawn outline is only a part
        ->and($group['leaves'][1]['outline_ratio'])->toEqual(5)
        ->and($group['leaves'][2]['outline_ratio'])->toEqual(2); // the others: outline drawn at half the measurement
});

it('lists a leaf without a measurement but leaves it out of the statistics, and says so', function () {
    $plant = PlantSpecies::create(['scientific_name' => 'Dipterocarpus oblongifolius']);
    cmpSheet($plant, 'Malaysia', [['area' => 10], ['area' => 999, 'no_measurement' => true], ['area' => 30]], 'Sarawak');
    cmpSheet($plant, 'Malaysia', [['area' => 1, 'no_measurement' => true]], 'Pahang'); // a group with nothing measured

    $c = comparison('?compare_by=region&compare[]=Sarawak&compare[]=Pahang', $plant);
    [$sarawak, $pahang] = $c['groups'];

    expect($sarawak['leaves'])->toHaveCount(3)
        ->and($sarawak['stats'])->toMatchArray(['leaves' => 2, 'sheets' => 1, 'unmeasured' => 1])
        ->and($sarawak['stats']['avg_area'])->toEqual(20) // 999 and 1 are not in it
        ->and($sarawak['stats']['max_area'])->toEqual(30);

    $unmeasured = collect($sarawak['leaves'])->firstWhere('measured', false);
    expect($unmeasured)->toMatchArray(['measured' => false, 'area_cm2' => null, 'perimeter_cm' => null, 'aspect_ratio' => null, 'outline_ratio' => null])
        ->and($unmeasured['polygon'])->not->toBeNull() // still drawn
        ->and(array_column($sarawak['leaves'], 'area_cm2'))->toEqual([30, 10, null]); // unmeasured last

    expect($pahang['leaves'])->toHaveCount(1)
        ->and($pahang['stats'])->toMatchArray(['leaves' => 0, 'sheets' => 0, 'unmeasured' => 1])
        ->and($pahang['stats'])->not->toHaveKey('avg_area');
});

it('matches a measurement to its leaf by name within the job, never to a leaf of another job', function () {
    $plant = PlantSpecies::create(['scientific_name' => 'Dipterocarpus oblongifolius']);
    $a = cmpSheet($plant, 'Malaysia', [['area' => 10]], 'Sarawak');
    $b = cmpSheet($plant, 'Malaysia', [['area' => 50, 'no_measurement' => true]], 'Sarawak');
    // a measurement row in job B under the name of job A's leaf must not reach A's leaf, nor B's unmeasured one
    $nameA = $a->sourceImage->components()->value('leaf_name');
    PlantMeasurement::create(['job_id' => $b->sourceImage->job_id, 'component_name' => $nameA, 'component_type' => 'leaf_whole', 'area' => 777, 'perimeter' => 1, 'aspect_ratio' => '1.0']);

    $leaves = collect(comparison('?compare_by=region&compare[]=Sarawak', $plant)['groups'][0]['leaves']);

    expect($leaves->firstWhere('sheet_id', $a->sheet_id)['area_cm2'])->toEqual(10)
        ->and($leaves->firstWhere('sheet_id', $b->sheet_id)['measured'])->toBeFalse();
});
