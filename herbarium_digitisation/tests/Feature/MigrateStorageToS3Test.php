<?php

use Illuminate\Support\Facades\Storage;

it('copies every file of the public disk, in subfolders too, and skips those already stored', function () {
    Storage::fake('public');
    Storage::fake('s3');
    foreach (['root.txt', 'herbarium-sheets/originals/a.jpg', 'herbarium-sheets/originals/b.jpg'] as $path) {
        Storage::disk('public')->put($path, $path);
    }
    Storage::disk('s3')->put('root.txt', 'already there');

    $this->artisan('storage:migrate-to-s3')->assertSuccessful();

    expect(Storage::disk('s3')->allFiles())->toEqualCanonicalizing(Storage::disk('public')->allFiles())
        ->and(Storage::disk('s3')->get('herbarium-sheets/originals/b.jpg'))->toBe('herbarium-sheets/originals/b.jpg')
        ->and(Storage::disk('s3')->get('root.txt'))->toBe('already there');
});
