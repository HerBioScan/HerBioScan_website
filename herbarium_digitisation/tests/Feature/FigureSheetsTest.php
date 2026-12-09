<?php

use App\Models\ExtractJob;
use App\Models\ExtractJobImage;
use App\Models\HerbariumSheets;
use App\Models\Institutions;
use App\Models\PlantMeasurement;
use App\Models\PlantSpecies;
use App\Services\PlantMeasurementAggregationService;

const FIG_HEADER = 'barcode,gbif_id,species,country,region,locality,year,collector,latitude,longitude,coordinates_approximate';

/** A job with one image per file name; each image gets a sheet carrying OCR's (wrong) species. */
function figJob(array $filenames, string $id = 'job-fig-1', bool $withSheets = true): array
{
    $job = ExtractJob::create(['external_job_id' => $id, 'job_name' => 'fig', 'status' => 'completed']);
    $ocr = PlantSpecies::firstOrCreate(['scientific_name' => 'Dipterocarpus alatus']);
    $images = $sheets = [];
    foreach ($filenames as $name) {
        $image = ExtractJobImage::create([
            'job_id' => $job->job_id, 'original_filename' => $name, 'stored_path' => "up/{$name}", 'thumbnail_path' => "thumb/{$name}",
            'accepted_for_submission' => true, 'px_per_cm' => 10, 'analysis_width' => 1000, 'analysis_height' => 1400,
        ]);
        $images[$name] = $image;
        if ($withSheets) {
            $sheets[$name] = HerbariumSheets::create([
                'source_image_id' => $image->image_id, 'plant_id' => $ocr->plant_id, 'scientific_name' => $ocr->scientific_name,
                'identified_as' => 'Dipterocarpus hallucifolius', 'country' => 'Burma', 'locality' => 'OCR guess',
            ]);
        }
    }

    return compact('job', 'images', 'sheets');
}

function figCsv(array $rows): string
{
    $path = tempnam(sys_get_temp_dir(), 'fig').'.csv';
    file_put_contents($path, FIG_HEADER."\n".implode("\n", $rows)."\n");

    return $path;
}

const FIG_ROW_A = '02566326,4014180383,Dipterocarpus oblongifolius,Malaysia,Peninsular Malaysia,"Lipis, Taman Negara, Pahang",1996,L. G. Saw,4.34027,101.887025,0';
const FIG_ROW_B = '02566357,4014193405,Dipterocarpus oblongifolius,Malaysia,Sarawak,"Ulu Balleh, Kapit",1969,A. Tinggi,1.905155,113.4499,1';

beforeEach(function () {
    $this->plant = PlantSpecies::create(['scientific_name' => 'Dipterocarpus oblongifolius']);
    $this->harvard = Institutions::create(['institution_name' => 'Harvard University']);
});

it('replaces the OCR values of a sheet with the GBIF record, matched by the barcode in the file name', function () {
    $f = figJob(['02566326.jpg', '02566357.JPG', 'unrelated.jpg']);

    $this->artisan('figure:link-sheets', ['csv' => figCsv([FIG_ROW_A, FIG_ROW_B]), 'job' => 'job-fig-1'])
        ->expectsOutputToContain('2 image(s) matched: 0 created, 2 updated, 0 unchanged, 0 failed')
        ->expectsOutputToContain('unrelated.jpg')
        ->assertSuccessful();

    $a = $f['sheets']['02566326.jpg']->refresh();
    expect($a->plant_id)->toBe($this->plant->plant_id)
        ->and($a->scientific_name)->toBe('Dipterocarpus oblongifolius')
        ->and($a->identified_as)->toBe('Dipterocarpus oblongifolius')
        ->and($a->country)->toBe('Malaysia')
        ->and($a->region)->toBe('Peninsular Malaysia')
        ->and($a->locality)->toBe('Lipis, Taman Negara, Pahang')
        ->and((float) $a->latitude)->toBe(4.34027)
        ->and((float) $a->longitude)->toBe(101.887025)
        ->and($a->coordinates_approximate)->toBeFalse()
        ->and($a->collection_date->year)->toBe(1996)
        ->and($a->collection_date_precision)->toBe('year')
        ->and($a->gbif_id)->toBe('4014180383')
        ->and($a->collector_name)->toBe('L. G. Saw')
        ->and($a->institution_name)->toBe('Harvard University Herbaria (A)')
        ->and($a->institution_id)->toBe($this->harvard->institution_id);

    expect($f['sheets']['02566357.JPG']->refresh())
        ->region->toBe('Sarawak')
        ->coordinates_approximate->toBeTrue()
        ->and($f['sheets']['unrelated.jpg']->refresh()->identified_as)->toBe('Dipterocarpus hallucifolius'); // not in the list: untouched
});

it('is idempotent: a second run changes nothing', function () {
    $f = figJob(['02566326.jpg']);
    $csv = figCsv([FIG_ROW_A]);
    $this->artisan('figure:link-sheets', ['csv' => $csv])->assertSuccessful();
    $stamp = $f['sheets']['02566326.jpg']->refresh()->updated_at;
    $this->travel(5)->minutes();

    $this->artisan('figure:link-sheets', ['csv' => $csv])
        ->expectsOutputToContain('1 image(s) matched: 0 created, 0 updated, 1 unchanged, 0 failed')
        ->assertSuccessful();

    expect($f['sheets']['02566326.jpg']->refresh()->updated_at->equalTo($stamp))->toBeTrue();
});

it('creates the sheet of an image that has none, with the images the other pages show', function () {
    $f = figJob(['02566326.jpg'], withSheets: false);

    $this->artisan('figure:link-sheets', ['csv' => figCsv([FIG_ROW_A])])
        ->expectsOutputToContain('1 created')
        ->assertSuccessful();

    $sheet = HerbariumSheets::where('source_image_id', $f['images']['02566326.jpg']->image_id)->first();
    expect($sheet->plant_id)->toBe($this->plant->plant_id)
        ->and($sheet->sheet_thumbnail_path)->toBe('thumb/02566326.jpg')
        ->and($sheet->sheet_uncorrected_path)->toBe('up/02566326.jpg');
});

it('writes nothing on a dry run, and fails on a species it does not know', function () {
    $f = figJob(['02566326.jpg']);

    $this->artisan('figure:link-sheets', ['csv' => figCsv([FIG_ROW_A]), '--dry-run' => true])
        ->expectsOutputToContain('0 created, 1 updated, 0 unchanged, 0 failed (dry run')
        ->assertSuccessful();
    expect($f['sheets']['02566326.jpg']->refresh()->country)->toBe('Burma');

    $this->artisan('figure:link-sheets', ['csv' => figCsv(['02566326,1,Dipterocarpus nonexistens,Malaysia,Sarawak,x,1990,y,,,0'])])
        ->expectsOutputToContain('1 failed')
        ->assertFailed();
    expect($f['sheets']['02566326.jpg']->refresh()->country)->toBe('Burma');
});

it('rejects a missing csv, a csv without a barcode column and an unknown job', function () {
    $this->artisan('figure:link-sheets', ['csv' => '/no/such.csv'])->assertFailed();

    $path = tempnam(sys_get_temp_dir(), 'fig').'.csv';
    file_put_contents($path, "species\nDipterocarpus alatus\n");
    $this->artisan('figure:link-sheets', ['csv' => $path])->expectsOutputToContain('missing column')->assertFailed();

    $this->artisan('figure:link-sheets', ['csv' => figCsv([FIG_ROW_A]), 'job' => 'nope'])->assertFailed();
});

it('matches a barcode whose leading zero a spreadsheet dropped', function () {
    $f = figJob(['02566326.jpg']);

    $this->artisan('figure:link-sheets', ['csv' => figCsv([str_replace('02566326', '2566326', FIG_ROW_A)]), 'job' => 'job-fig-1'])
        ->expectsOutputToContain('1 image(s) matched')
        ->assertSuccessful();

    expect($f['sheets']['02566326.jpg']->refresh()->country)->toBe('Malaysia');
});

// --- attribution: a measurement belongs to the sheet of the image it was measured on

it('credits measurements to the sheet of their own image: by component, else by filename prefix, never by first image', function () {
    $f = figJob(['02566326.jpg', '02566357.jpg']);
    $this->artisan('figure:link-sheets', ['csv' => figCsv([FIG_ROW_A, FIG_ROW_B])])->assertSuccessful();
    [$a, $b] = [$f['sheets']['02566326.jpg'], $f['sheets']['02566357.jpg']];
    $job = $f['job'];

    // leaf 0 of image A has a component; leaf 0 of image B does not, so its name's prefix places it
    $f['images']['02566326.jpg']->components()->create([
        'class_id' => 0, 'class_name' => 'leaf_whole', 'leaf_name' => '02566326__leaf_0', 'polygon' => [[0, 0], [1, 1], [1, 0]], 'status' => 'confirmed', 'source' => 'model',
    ]);
    foreach ([['02566326__leaf_0', 10, null], ['02566357__leaf_0', 20, 'leaf_whole'], ['02566357__leaf_1', 40, 'leaf_whole'], ['unknown__leaf_0', 999, 'leaf_whole']] as [$name, $area, $type]) {
        PlantMeasurement::create(['job_id' => $job->job_id, 'component_name' => $name, 'component_type' => $type, 'area' => $area, 'perimeter' => 1, 'aspect_ratio' => '2.0']);
    }

    $bySheet = (new PlantMeasurementAggregationService)->averagesBySheetIds([$a->sheet_id, $b->sheet_id]);

    expect($bySheet[$a->sheet_id]['leaf_whole']['count'])->toBe(1)
        ->and($bySheet[$a->sheet_id]['leaf_whole']['avg_area'])->toEqual(10)
        ->and($bySheet[$b->sheet_id]['leaf_whole']['count'])->toBe(2)
        ->and($bySheet[$b->sheet_id]['leaf_whole']['avg_area'])->toEqual(30);
    // the leaf of an unknown image in a multi-image job is left out, not given to the first image
    expect(array_sum(array_map(fn ($s) => $s['leaf_whole']['count'], $bySheet)))->toBe(3);
});

it('still credits the leaves of a single-image job to its one sheet', function () {
    $f = figJob(['whatever.jpg']);
    PlantMeasurement::create(['job_id' => $f['job']->job_id, 'component_name' => 'other_name__leaf_0', 'component_type' => 'leaf_whole', 'area' => 7, 'perimeter' => 1, 'aspect_ratio' => '1.0']);

    $sheet = $f['sheets']['whatever.jpg'];
    expect((new PlantMeasurementAggregationService)->averagesBySheetIds([$sheet->sheet_id])[$sheet->sheet_id]['leaf_whole']['count'])->toBe(1);
});
