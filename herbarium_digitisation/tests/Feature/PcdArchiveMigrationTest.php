<?php

use Illuminate\Contracts\Filesystem\Filesystem;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;

// The migration that removes the PCD labelling tables must keep their content first. The tables are
// already gone in a migrated test database, so each test rebuilds the few columns the archive reads.

function pcdMigration(): Migration
{
    static $migration = null;

    return $migration ??= require database_path('migrations/2026_10_19_000000_drop_pcd_labelling_and_retraining.php');
}

function pcdTables(): void
{
    Schema::dropIfExists('pcd_annotations');
    Schema::dropIfExists('pcd_images');
    Schema::dropIfExists('pcd_retrain_runs');
    Schema::create('pcd_images', function (Blueprint $table) {
        $table->id('image_id');
        $table->string('original_filename');
        $table->string('storage_path');
        $table->string('display_path')->nullable();
        $table->string('thumbnail_path')->nullable();
        $table->string('split')->nullable();
        $table->timestamp('verified_at')->nullable();
    });
    Schema::create('pcd_annotations', function (Blueprint $table) {
        $table->id('annotation_id');
        $table->unsignedBigInteger('pcd_image_id');
        $table->unsignedTinyInteger('class_id');
        $table->decimal('x_center', 8, 6);
        $table->decimal('y_center', 8, 6);
        $table->decimal('width', 8, 6);
        $table->decimal('height', 8, 6);
    });
    Schema::create('pcd_retrain_runs', function (Blueprint $table) {
        $table->id();
        $table->string('external_run_id');
    });
}

function pcdImage(string $name, ?string $split, array $boxes): int
{
    Storage::disk('s3')->put("pcd-images/originals/{$name}.jpg", "bytes-{$name}");
    Storage::disk('s3')->put("pcd-images/display/{$name}.jpg", 'display');
    Storage::disk('s3')->put("pcd-images/thumbnails/{$name}.jpg", 'thumb');

    $id = DB::table('pcd_images')->insertGetId([
        'original_filename' => "{$name}.jpg",
        'storage_path' => "pcd-images/originals/{$name}.jpg",
        'display_path' => "pcd-images/display/{$name}.jpg",
        'thumbnail_path' => "pcd-images/thumbnails/{$name}.jpg",
        'split' => $split,
    ], 'image_id');

    foreach ($boxes as $classId) {
        DB::table('pcd_annotations')->insert([
            'pcd_image_id' => $id, 'class_id' => $classId,
            'x_center' => 0.5, 'y_center' => 0.25, 'width' => 0.1, 'height' => 0.2,
        ]);
    }

    return $id;
}

function zipEntries(string $path): array
{
    $zip = new ZipArchive;
    $zip->open($path);
    $names = [];
    for ($i = 0; $i < $zip->numFiles; $i++) {
        $names[] = $zip->getNameIndex($i);
    }
    $content = fn (string $name) => $zip->getFromName($name);

    return [$names, $content];
}

beforeEach(function () {
    Storage::fake('s3');
    pcdTables();
    putenv('PCD_ARCHIVE_KEEP_S3');
    // Never the real archive directory: it can hold the only copy of someone's labels.
    $this->archiveDir = sys_get_temp_dir().'/pcd-archive-test-'.uniqid();
    putenv('PCD_ARCHIVE_DIR='.$this->archiveDir);
});

afterEach(function () {
    foreach (glob($this->archiveDir.'/*.zip') ?: [] as $file) {
        unlink($file);
    }
    @rmdir($this->archiveDir);
    putenv('PCD_ARCHIVE_DIR');
});

it('archives every annotated image with its YOLO labels and the table rows, verified or not', function () {
    $verified = pcdImage('a', 'train', [0, 5]);
    DB::table('pcd_images')->where('image_id', $verified)->update(['verified_at' => now()]);
    $unverified = pcdImage('b', null, [1]);
    pcdImage('c', 'val', []); // no boxes: nothing to train from, but its row is kept

    $path = pcdMigration()->archive();

    [$names, $content] = zipEntries($path);
    expect($names)->toContain("images/train/{$verified}.jpg", "labels/train/{$verified}.txt", "images/unsplit/{$unverified}.jpg")
        ->and($names)->toContain('data/pcd_images.json', 'data/pcd_annotations.json', 'data/pcd_retrain_runs.json', 'classes.txt', 'manifest.json')
        ->and($names)->not->toContain('images/val/3.jpg')
        ->and($content("images/train/{$verified}.jpg"))->toBe('bytes-a')
        ->and(explode("\n", $content("labels/train/{$verified}.txt")))->toBe(['0 0.500000 0.250000 0.100000 0.200000', '5 0.500000 0.250000 0.100000 0.200000'])
        ->and(json_decode($content('data/pcd_images.json'), true))->toHaveCount(3)
        ->and(json_decode($content('data/pcd_annotations.json'), true))->toHaveCount(3)
        ->and(json_decode($content('manifest.json'), true))->toMatchArray(['images' => 3, 'annotations' => 3, 'images_in_zip' => 2]);
});

it('removes the archived images from object storage afterwards, and only those', function () {
    pcdImage('a', 'train', [0]);
    pcdImage('c', 'val', []);

    pcdMigration()->archive();

    Storage::disk('s3')->assertMissing(['pcd-images/originals/a.jpg', 'pcd-images/display/a.jpg', 'pcd-images/thumbnails/a.jpg']);
    Storage::disk('s3')->assertExists('pcd-images/originals/c.jpg'); // not in the archive, so not deleted
});

it('keeps object storage when told to', function () {
    pcdImage('a', 'train', [0]);
    putenv('PCD_ARCHIVE_KEEP_S3=true');

    pcdMigration()->archive();

    Storage::disk('s3')->assertExists('pcd-images/originals/a.jpg');
});

it('notes an image that is gone from storage instead of failing', function () {
    $id = pcdImage('a', 'train', [0]);
    Storage::disk('s3')->delete('pcd-images/originals/a.jpg');

    $path = pcdMigration()->archive();

    [$names, $content] = zipEntries($path);
    expect($names)->not->toContain("images/train/{$id}.jpg")
        ->and(json_decode($content('manifest.json'), true)['images_missing_from_storage'])->toBe(['pcd-images/originals/a.jpg'])
        ->and(json_decode($content('data/pcd_images.json'), true))->toHaveCount(1);
});

it('has nothing to archive on a database that never used the labelling tab', function () {
    expect(pcdMigration()->archive())->toBeNull();

    Schema::dropIfExists('pcd_annotations');
    Schema::dropIfExists('pcd_images');
    Schema::dropIfExists('pcd_retrain_runs');
    expect(pcdMigration()->archive())->toBeNull();
});

it('drops the tables only after the archive is written', function () {
    pcdImage('a', 'train', [0]);

    pcdMigration()->up();

    expect(Schema::hasTable('pcd_images'))->toBeFalse()
        ->and(Schema::hasTable('pcd_annotations'))->toBeFalse()
        ->and(Schema::hasTable('pcd_retrain_runs'))->toBeFalse()
        ->and(glob($this->archiveDir.'/pcd-archive-*.zip'))->toHaveCount(1);
});

it('stops with the tables intact when the archive cannot be completed', function () {
    pcdImage('a', 'train', [0]);
    // Unreachable object storage: reading throws instead of returning nothing.
    Storage::set('s3', Mockery::mock(Filesystem::class, function ($mock) {
        $mock->shouldReceive('readStream')->andThrow(new RuntimeException('storage unreachable'));
    }));

    expect(fn () => pcdMigration()->up())->toThrow(RuntimeException::class, 'storage unreachable');
    expect(Schema::hasTable('pcd_images'))->toBeTrue()
        ->and(DB::table('pcd_annotations')->count())->toBe(1);
});

it('cannot be rolled back', function () {
    expect(fn () => pcdMigration()->down())->toThrow(RuntimeException::class);
});
