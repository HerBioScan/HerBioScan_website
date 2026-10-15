<?php

namespace Tests\Feature;

use App\Models\PcdAnnotation;
use App\Models\PcdImage;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class PcdClassSamplesTest extends TestCase
{
    use RefreshDatabase;

    private function sampleUrls(): array
    {
        $response = $this->actingAs(User::factory()->create())->getJson('/api/pcd-class-samples');
        $response->assertOk();

        return collect($response->json('samples'))->pluck('url', 'classId')->all();
    }

    private function annotatedImage(int $classId, ?string $verifiedAt): PcdImage
    {
        $file = UploadedFile::fake()->image('sheet.jpg', 800, 600);
        $path = 'pcd-images/display/'.$file->hashName();
        Storage::disk('s3')->put($path, $file->getContent());

        $image = PcdImage::factory()->create([
            'storage_path' => $path,
            'display_path' => $path,
            'verified_at' => $verifiedAt,
        ]);

        PcdAnnotation::create([
            'pcd_image_id' => $image->image_id,
            'class_id' => $classId,
            'x_center' => 0.5,
            'y_center' => 0.5,
            'width' => 0.4,
            'height' => 0.4,
        ]);

        return $image;
    }

    public function test_verified_annotation_is_cropped_and_cached_for_its_class(): void
    {
        Storage::fake('s3');
        $this->annotatedImage(2, now());

        $urls = $this->sampleUrls();

        $this->assertNotNull($urls[2]);
        Storage::disk('s3')->assertExists('pcd-images/class-samples/2.jpg');
        $this->assertCount(11, $urls);
        $this->assertNull($urls[0]);
        $this->assertNull($urls[10]);
    }

    public function test_unverified_annotations_are_ignored(): void
    {
        Storage::fake('s3');
        $this->annotatedImage(2, null);

        $this->assertNull($this->sampleUrls()[2]);
        Storage::disk('s3')->assertMissing('pcd-images/class-samples/2.jpg');
    }

    public function test_unreachable_storage_yields_no_samples_instead_of_an_error(): void
    {
        Storage::shouldReceive('disk')->with('s3')->andThrow(new \RuntimeException('s3 unreachable'));

        $urls = $this->sampleUrls();

        $this->assertCount(11, $urls);
        $this->assertSame([null], array_values(array_unique($urls)));
    }

    public function test_curated_image_overrides_the_derived_crop(): void
    {
        Storage::fake('s3');
        $this->annotatedImage(0, now());

        $curated = public_path('images/pcd-classes/leaf_whole.jpg');
        $existed = is_dir(dirname($curated));
        @mkdir(dirname($curated), 0777, true);
        file_put_contents($curated, 'x');

        try {
            $urls = $this->sampleUrls();

            $this->assertStringEndsWith('images/pcd-classes/leaf_whole.jpg', $urls[0]);
            Storage::disk('s3')->assertMissing('pcd-images/class-samples/0.jpg');
        } finally {
            @unlink($curated);
            if (! $existed) {
                @rmdir(dirname($curated));
            }
        }
    }
}
