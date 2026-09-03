<?php

namespace Tests\Feature;

use App\Models\PcdImage;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;
use ZipArchive;

class PcdAnnotationTest extends TestCase
{
    use RefreshDatabase;

    private function authUser(): User
    {
        return User::factory()->create();
    }

    public function test_upload_stores_image_and_creates_record(): void
    {
        Storage::fake('s3');

        $response = $this->actingAs($this->authUser())->postJson('/api/pcd-images', [
            'image' => UploadedFile::fake()->image('sheet.jpg', 800, 600),
        ]);

        $response->assertOk();
        $this->assertDatabaseCount('pcd_images', 1);

        $image = PcdImage::first();
        $this->assertSame(800, $image->width);
        $this->assertSame(600, $image->height);
        Storage::disk('s3')->assertExists($image->storage_path);
        Storage::disk('s3')->assertExists($image->thumbnail_path);
    }

    public function test_saving_annotations_replaces_existing_set_on_resubmit(): void
    {
        $user = $this->authUser();

        $image = PcdImage::create([
            'original_filename' => 'sheet.jpg',
            'storage_path' => 'pcd-images/originals/sheet.jpg',
            'width' => 1000,
            'height' => 500,
            'uploaded_by' => $user->user_id,
        ]);

        $firstBoxes = [
            ['class_id' => 0, 'x_center' => 0.5, 'y_center' => 0.5, 'width' => 0.2, 'height' => 0.2],
            ['class_id' => 1, 'x_center' => 0.3, 'y_center' => 0.3, 'width' => 0.1, 'height' => 0.1],
        ];

        $this->actingAs($user)
            ->putJson("/api/pcd-images/{$image->image_id}/annotations", ['boxes' => $firstBoxes])
            ->assertOk();

        $this->assertDatabaseCount('pcd_annotations', 2);

        $secondBoxes = [
            ['class_id' => 5, 'x_center' => 0.6, 'y_center' => 0.4, 'width' => 0.15, 'height' => 0.25],
        ];

        $this->actingAs($user)
            ->putJson("/api/pcd-images/{$image->image_id}/annotations", ['boxes' => $secondBoxes])
            ->assertOk();

        $this->assertDatabaseCount('pcd_annotations', 1);
        $this->assertDatabaseHas('pcd_annotations', ['class_id' => 5, 'pcd_image_id' => $image->image_id]);
    }

    public function test_export_produces_yolo_labels_matching_saved_coordinates(): void
    {
        Storage::fake('s3');
        $user = $this->authUser();

        Storage::disk('s3')->put('pcd-images/originals/a.jpg', 'fake-bytes');

        $image = PcdImage::create([
            'original_filename' => 'a.jpg',
            'storage_path' => 'pcd-images/originals/a.jpg',
            'width' => 1000,
            'height' => 500,
            'split' => 'train',
            'uploaded_by' => $user->user_id,
        ]);

        $image->annotations()->create([
            'class_id' => 3,
            'x_center' => 0.123456,
            'y_center' => 0.654321,
            'width' => 0.2,
            'height' => 0.4,
            'annotator_id' => $user->user_id,
        ]);

        $response = $this->actingAs($user)->get('/api/pcd-images/export');
        $response->assertOk();

        $zipPath = $response->getFile()->getPathname();
        $zip = new ZipArchive;
        $zip->open($zipPath);

        $this->assertNotFalse($zip->locateName("images/train/{$image->image_id}.jpg"));
        $label = $zip->getFromName("labels/train/{$image->image_id}.txt");
        $zip->close();

        $this->assertSame('3 0.123456 0.654321 0.200000 0.400000', trim($label));
    }

    public function test_images_without_split_or_annotations_are_excluded_from_export(): void
    {
        Storage::fake('s3');
        $user = $this->authUser();

        // No split assigned.
        PcdImage::create([
            'original_filename' => 'no-split.jpg',
            'storage_path' => 'pcd-images/originals/no-split.jpg',
            'width' => 100,
            'height' => 100,
            'uploaded_by' => $user->user_id,
        ]);

        // Split assigned but no annotations.
        PcdImage::create([
            'original_filename' => 'no-annotations.jpg',
            'storage_path' => 'pcd-images/originals/no-annotations.jpg',
            'width' => 100,
            'height' => 100,
            'split' => 'val',
            'uploaded_by' => $user->user_id,
        ]);

        $this->actingAs($user)
            ->get('/api/pcd-images/export')
            ->assertStatus(422);
    }
}
