<?php

use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\URL;

// A few-hundred-byte PNG whose header claims a huge canvas. Resolution is not limited, only file size.
function bombPng(int $width = 20000, int $height = 20000): UploadedFile
{
    $ihdr = pack('NNCCCCC', $width, $height, 8, 2, 0, 0, 0);
    $chunk = fn (string $type, string $data) => pack('N', strlen($data)) . $type . $data
        . pack('N', crc32($type . $data));
    $png = "\x89PNG\r\n\x1a\n" . $chunk('IHDR', $ihdr) . $chunk('IDAT', gzcompress('')) . $chunk('IEND', '');
    $path = tempnam(sys_get_temp_dir(), 'bomb') . '.png';
    file_put_contents($path, $png);

    return new UploadedFile($path, 'bomb.png', 'image/png', null, true);
}

it('does not limit image resolution, only file size', function () {
    $rules = (new \App\Http\Requests\SubmitDigitisationJobRequest())->rules();
    $validator = \Illuminate\Support\Facades\Validator::make(
        ['run_name' => 'Hi-res', 'files' => [bombPng()]],
        $rules
    );

    expect($validator->errors()->has('files.0'))->toBeFalse();
});

it('rejects a file over 50 MB on /digitisation', function () {
    $this->actingAs(User::factory()->create())
        ->postJson('/digitisation', [
            'run_name' => 'Big',
            'files' => [UploadedFile::fake()->image('big.jpg')->size(51201)],
        ])
        ->assertUnprocessable()
        ->assertJsonValidationErrors('files.0');
});

it('rejects a file over 50 MB on /api/identify', function () {
    $this->actingAs(User::factory()->create())
        ->postJson('/api/identify', ['file' => UploadedFile::fake()->image('big.jpg')->size(51201)])
        ->assertUnprocessable()
        ->assertJsonValidationErrors('file');
});

it('rejects more than 20 files on the phone scan endpoint', function () {
    Queue::fake();
    $user = User::factory()->create();
    $url = URL::temporarySignedRoute('mobile.scan', now()->addMinutes(60), ['uid' => $user->getAuthIdentifier()]);

    $this->post($url, [
        'files' => array_map(fn ($i) => UploadedFile::fake()->image("p{$i}.jpg"), range(1, 21)),
    ])->assertSessionHasErrors('files');
});

it('rejects a file over 50 MB on the phone scan endpoint', function () {
    Queue::fake();
    $user = User::factory()->create();
    $url = URL::temporarySignedRoute('mobile.scan', now()->addMinutes(60), ['uid' => $user->getAuthIdentifier()]);

    $this->post($url, ['files' => [UploadedFile::fake()->image('big.jpg')->size(51201)]])
        ->assertSessionHasErrors('files.0');
});

it('rejects an annotation image over 50 MB', function () {
    $this->actingAs(User::factory()->create())
        ->postJson('/api/annotations', [
            'raw_ocr_text' => 'text',
            'edited_details' => ['a' => 'b'],
            'original_image' => UploadedFile::fake()->image('a.jpg')->size(51201),
        ])
        ->assertUnprocessable()
        ->assertJsonValidationErrors('original_image');
});

it('accepts an annotation image between 10 MB and 50 MB at the validation layer', function () {
    $this->actingAs(User::factory()->create())
        ->postJson('/api/annotations', [
            'raw_ocr_text' => 'text',
            'edited_details' => ['a' => 'b'],
            'original_image' => UploadedFile::fake()->image('a.jpg')->size(20480),
        ])
        ->assertJsonMissingValidationErrors('original_image');
});

it('throttles repeated registration attempts', function () {
    RateLimiter::clear('register');
    for ($i = 0; $i < 10; $i++) {
        $this->post('/register', []);
    }

    $this->post('/register', [])->assertStatus(429);
});

it('skips thumbnail generation for an image too large for GD memory but still stores the original', function () {
    $service = app(\App\Services\UploadStorageService::class);
    $stored = $service->storeUploadedFile(bombPng(), 'thumb-skip-' . uniqid());

    expect($stored['thumbnail_path'])->toBeNull();
    expect(file_exists($stored['absolute_path']))->toBeTrue();

    @unlink($stored['absolute_path']);
});
