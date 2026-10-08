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
        // First image in an empty dataset always goes to train — see
        // PcdImage::nextSplit().
        $this->assertSame('train', $image->split);
        Storage::disk('s3')->assertExists($image->storage_path);
        Storage::disk('s3')->assertExists($image->thumbnail_path);
    }

    public function test_upload_over_size_cap_is_rejected_with_validation_error(): void
    {
        Storage::fake('s3');

        $response = $this->actingAs($this->authUser())->postJson('/api/pcd-images', [
            'image' => UploadedFile::fake()->image('huge.jpg', 100, 100)->size(102401),
        ]);

        $response->assertUnprocessable()->assertJsonValidationErrors('image');
    }

    public function test_upload_assigns_split_automatically_toward_target_ratio(): void
    {
        Storage::fake('s3');
        $user = $this->authUser();

        PcdImage::factory()->for($user, 'uploader')->count(8)->create(['split' => 'train']);

        $response = $this->actingAs($user)->postJson('/api/pcd-images', [
            'image' => UploadedFile::fake()->image('sheet.jpg', 800, 600),
        ]);

        $response->assertOk();
        $response->assertJsonPath('image.split', 'val');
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
        $image->update(['verified_at' => now(), 'verified_by' => $user->user_id]);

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

        // Split + annotations, but never verified.
        $unverified = PcdImage::create([
            'original_filename' => 'unverified.jpg',
            'storage_path' => 'pcd-images/originals/unverified.jpg',
            'width' => 100,
            'height' => 100,
            'split' => 'test',
            'uploaded_by' => $user->user_id,
        ]);
        $unverified->annotations()->create([
            'class_id' => 0,
            'x_center' => 0.5,
            'y_center' => 0.5,
            'width' => 0.2,
            'height' => 0.2,
            'annotator_id' => $user->user_id,
        ]);

        $this->actingAs($user)
            ->get('/api/pcd-images/export')
            ->assertStatus(422);
    }

    public function test_verify_requires_annotations(): void
    {
        $user = $this->authUser();

        $image = PcdImage::create([
            'original_filename' => 'sheet.jpg',
            'storage_path' => 'pcd-images/originals/sheet.jpg',
            'width' => 1000,
            'height' => 500,
            'uploaded_by' => $user->user_id,
        ]);

        $this->actingAs($user)
            ->putJson("/api/pcd-images/{$image->image_id}/verify")
            ->assertStatus(422);

        $this->assertNull($image->fresh()->verified_at);
    }

    public function test_verify_marks_upload_sourced_image_verified_without_resuming(): void
    {
        $user = $this->authUser();

        $image = PcdImage::create([
            'original_filename' => 'sheet.jpg',
            'storage_path' => 'pcd-images/originals/sheet.jpg',
            'width' => 1000,
            'height' => 500,
            'source' => 'upload',
            'uploaded_by' => $user->user_id,
        ]);
        $image->annotations()->create([
            'class_id' => 0,
            'x_center' => 0.5,
            'y_center' => 0.5,
            'width' => 0.2,
            'height' => 0.2,
            'annotator_id' => $user->user_id,
        ]);

        $response = $this->actingAs($user)
            ->putJson("/api/pcd-images/{$image->image_id}/verify")
            ->assertOk();

        $response->assertJsonPath('resumed', false);
        $image->refresh();
        $this->assertNotNull($image->verified_at);
        $this->assertSame($user->user_id, $image->verified_by);
    }

    public function test_saving_annotations_clears_verification(): void
    {
        $user = $this->authUser();

        $image = PcdImage::create([
            'original_filename' => 'sheet.jpg',
            'storage_path' => 'pcd-images/originals/sheet.jpg',
            'width' => 1000,
            'height' => 500,
            'uploaded_by' => $user->user_id,
            'verified_at' => now(),
            'verified_by' => $user->user_id,
        ]);

        $this->actingAs($user)
            ->putJson("/api/pcd-images/{$image->image_id}/annotations", [
                'boxes' => [['class_id' => 0, 'x_center' => 0.5, 'y_center' => 0.5, 'width' => 0.2, 'height' => 0.2]],
            ])
            ->assertOk();

        $image->refresh();
        $this->assertNull($image->verified_at);
        $this->assertNull($image->verified_by);
    }

    public function test_bulk_delete_removes_only_selected_images(): void
    {
        Storage::fake('s3');
        $user = $this->authUser();

        $toDelete = PcdImage::factory()->for($user, 'uploader')->create();
        $toKeep = PcdImage::factory()->for($user, 'uploader')->create();

        $this->actingAs($user)
            ->postJson('/api/pcd-images/bulk-delete', ['ids' => [$toDelete->image_id]])
            ->assertOk();

        $this->assertDatabaseMissing('pcd_images', ['image_id' => $toDelete->image_id]);
        $this->assertDatabaseHas('pcd_images', ['image_id' => $toKeep->image_id]);
    }

    public function test_auto_split_pending_tops_up_toward_target_ratio_without_touching_existing_assignments(): void
    {
        $user = $this->authUser();

        // Pre-existing assignments deliberately skewed away from 80/10/10 —
        // heavy on train, nothing on val/test yet.
        $existingTrain = PcdImage::factory()->for($user, 'uploader')->count(8)->create(['split' => 'train']);
        $unassigned = PcdImage::factory()->for($user, 'uploader')->count(10)->create(['split' => null]);

        $result = PcdImage::autoSplitPending();

        // Combined total is 18 (8 existing + 10 newly assigned); target
        // shares are 80/10/10 of 18 = 14.4 / 1.8 / 1.8 -> largest-remainder
        // apportionment gives 14/2/2. 8 of the 14 train slots are already
        // filled, so only 6 of the 10 unassigned should go to train, with
        // the remaining 4 split 2/2 across val/test.
        $this->assertSame(10, $result['assigned']);
        $this->assertSame(6, $result['train']);
        $this->assertSame(2, $result['val']);
        $this->assertSame(2, $result['test']);

        // Existing train assignments must be untouched.
        foreach ($existingTrain as $image) {
            $this->assertDatabaseHas('pcd_images', ['image_id' => $image->image_id, 'split' => 'train']);
        }

        $splitCounts = PcdImage::whereIn('image_id', $unassigned->pluck('image_id'))
            ->selectRaw('split, count(*) as c')
            ->groupBy('split')
            ->pluck('c', 'split');

        $this->assertSame(6, $splitCounts['train'] ?? 0);
        $this->assertSame(2, $splitCounts['val'] ?? 0);
        $this->assertSame(2, $splitCounts['test'] ?? 0);
        $this->assertNull($splitCounts[''] ?? null);
    }

    public function test_auto_split_pending_is_a_noop_when_nothing_unassigned(): void
    {
        $user = $this->authUser();
        PcdImage::factory()->for($user, 'uploader')->create(['split' => 'train']);

        $result = PcdImage::autoSplitPending();

        $this->assertSame(['assigned' => 0, 'train' => 0, 'val' => 0, 'test' => 0], $result);
    }

    public function test_auto_split_command_backfills_unassigned_images(): void
    {
        $user = $this->authUser();
        PcdImage::factory()->for($user, 'uploader')->count(2)->create(['split' => null]);

        $this->artisan('pcd:auto-split')
            ->expectsOutputToContain('Auto-split 2 image(s)')
            ->assertExitCode(0);

        $this->assertDatabaseMissing('pcd_images', ['split' => null]);
    }
}
