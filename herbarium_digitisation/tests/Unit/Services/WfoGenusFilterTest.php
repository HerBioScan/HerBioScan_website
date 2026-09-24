<?php

use App\Services\WfoGenusFilter;
use Illuminate\Support\Facades\File;

uses(Tests\TestCase::class);

/**
 * @param  array<int, array<int, string>>  $rows  first row is the header
 */
function writeWfoTsv(string $path, array $rows): void
{
    file_put_contents($path, implode("\n", array_map(fn ($r) => implode("\t", $r), $rows)) . "\n");
}

function readWfoTsv(string $path): array
{
    $handle = fopen($path, 'r');
    $header = fgetcsv($handle, null, "\t", '"', '');
    $rows = [];
    while (($fields = fgetcsv($handle, null, "\t", '"', '')) !== false) {
        $rows[] = array_combine($header, $fields);
    }
    fclose($handle);

    return $rows;
}

beforeEach(function () {
    $this->dir = sys_get_temp_dir() . '/wfo_filter_test_' . uniqid();
    $this->in = "$this->dir/in";
    $this->out = "$this->dir/out";
    mkdir($this->in, 0777, true);

    writeWfoTsv("$this->in/name.tsv", [
        ['ID', 'scientificName', 'genus', 'referenceID'],
        ['n1', 'Dipterocarpus alatus', 'Dipterocarpus', 'r1'],
        ['n2', 'Shorea robusta', 'Shorea', 'r2'],
        ['n3', 'Mocanera alata', 'Mocanera', 'r3'], // basionym under another genus
        ['n4', '"Dipterocarpus ""quoted"" sp."', 'Dipterocarpus', ''],
    ]);
    writeWfoTsv("$this->in/taxon.tsv", [
        ['ID', 'nameID', 'referenceID'],
        ['t1', 'n1', 'r4'],
        ['t2', 'n2', 'r2'],
    ]);
    writeWfoTsv("$this->in/synonym.tsv", [
        ['ID', 'taxonID', 'nameID', 'referenceID'],
        ['s1', 't1', 'n3', 'r5'],
        ['s2', 't2', 'n2', ''],
    ]);
    writeWfoTsv("$this->in/typematerial.tsv", [
        ['ID', 'nameID', 'citation'],
        ['tm1', 'n1', 'Type A'],
        ['tm2', 'n2', 'Type B'],
        ['tm3', 'n3', 'Type C'],
    ]);
    writeWfoTsv("$this->in/reference.tsv", [
        ['ID', 'citation'],
        ['r1', 'Ref 1'], ['r2', 'Ref 2'], ['r3', 'Ref 3'], ['r4', 'Ref 4'], ['r5', 'Ref 5'],
    ]);
});

afterEach(function () {
    File::deleteDirectory($this->dir);
});

it('keeps genus rows, their synonyms, basionyms, type material and references', function () {
    $counts = (new WfoGenusFilter)->filter($this->in, $this->out, 'Dipterocarpus');

    expect($counts)->toBe(['name' => 3, 'taxon' => 1, 'synonym' => 1, 'typematerial' => 2, 'reference' => 4]);

    $names = readWfoTsv("$this->out/name.tsv");
    // Genus rows first (source order), then basionyms pulled in via synonyms.
    expect(array_column($names, 'ID'))->toBe(['n1', 'n4', 'n3'])
        ->and($names[1]['scientificName'])->toBe('Dipterocarpus "quoted" sp.');

    expect(array_column(readWfoTsv("$this->out/taxon.tsv"), 'ID'))->toBe(['t1'])
        ->and(array_column(readWfoTsv("$this->out/synonym.tsv"), 'ID'))->toBe(['s1'])
        ->and(array_column(readWfoTsv("$this->out/typematerial.tsv"), 'ID'))->toBe(['tm1', 'tm3'])
        ->and(array_column(readWfoTsv("$this->out/reference.tsv"), 'ID'))->toBe(['r1', 'r3', 'r4', 'r5']);
});

it('throws when a required column is missing', function () {
    writeWfoTsv("$this->in/taxon.tsv", [['ID', 'someOtherColumn'], ['t1', 'n1']]);

    (new WfoGenusFilter)->filter($this->in, $this->out, 'Dipterocarpus');
})->throws(RuntimeException::class, 'taxon.tsv is missing column(s): nameID');

it('throws when a source file is missing', function () {
    unlink("$this->in/synonym.tsv");

    (new WfoGenusFilter)->filter($this->in, $this->out, 'Dipterocarpus');
})->throws(RuntimeException::class, 'synonym.tsv');
