<?php

use App\Jobs\SyncComponentCropsJob;
use App\Models\ExtractJob;
use App\Models\ExtractJobArtifact;
use App\Models\ExtractJobImage;
use App\Models\User;
use App\Services\ComponentCropService;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;

const CROP_RUN = 'Run 1_1';

/**
 * A 400 x 300 all-red sheet on disk with one leaf (triangle) and one flower (square), each with the
 * crop HerbaScan would have written ('ORIGINAL' bytes, so a rebuild is easy to tell).
 *
 * @return array{0: ExtractJob, 1: ExtractJobImage, 2: string}
 */
function cropSheet(): array
{
    Storage::fake('outputs');
    config()->set('services.digitisation_outputs.disk', 'outputs');

    $uploads = sys_get_temp_dir().'/crop-sync-'.uniqid();
    File::ensureDirectoryExists("{$uploads}/crop");
    $sheet = imagecreatetruecolor(400, 300);
    imagefill($sheet, 0, 0, imagecolorallocate($sheet, 220, 20, 20));
    imagejpeg($sheet, "{$uploads}/crop/a.jpg", 95);
    config()->set('services.image_quality_check.uploads_dir', $uploads);

    $job = ExtractJob::create(['external_job_id' => 'job-crop-001', 'job_name' => 'Crops', 'status' => 'completed', 'user_id' => User::factory()->create()->user_id]);
    $image = ExtractJobImage::create([
        'job_id' => $job->job_id, 'original_filename' => 'a.jpg', 'stored_path' => 'crop/a.jpg',
        'accepted_for_submission' => true, 'review_status' => 'pending', 'analysis_width' => 400, 'analysis_height' => 300,
        'dropped_detections' => [], 'components_imported_at' => now(),
    ]);
    $image->components()->create([
        'class_id' => 0, 'class_name' => 'leaf_whole', 'bbox_xyxy' => [50, 50, 150, 150],
        'polygon' => [[50, 50], [150, 50], [100, 150]], 'leaf_name' => 'a__leaf_50-50-150-150',
    ]);
    $image->components()->create([
        'class_id' => 5, 'class_name' => 'flower_one', 'bbox_xyxy' => [200, 100, 300, 200],
        'polygon' => [[200, 100], [300, 100], [300, 200], [200, 200]],
    ]);
    cropArtifact($job, 'Leaves', 'a__leaf_whole_50-50-150-150.jpg');
    cropArtifact($job, 'PlantComponents', 'a__flower_one_200-100-300-200.jpg');

    return [$job, $image, $uploads];
}

function cropArtifact(ExtractJob $job, string $folder, string $name): ExtractJobArtifact
{
    $path = CROP_RUN."/Segmentation/{$folder}/{$name}";
    $stored = "digitisation/outputs/{$job->external_job_id}/".md5($path).'.jpg';
    Storage::disk('outputs')->put($stored, 'ORIGINAL');

    return ExtractJobArtifact::create([
        'job_id' => $job->job_id, 'source_path' => $path, 'media_type' => 'image', 'extension' => 'jpg',
        'mime_type' => 'image/jpeg', 'storage_disk' => 'outputs', 'storage_path' => $stored,
        'storage_status' => 'stored',
    ]);
}

function cropBytes(ExtractJob $job, string $folder, string $name): ?string
{
    $artifact = $job->artifacts()->where('source_path', CROP_RUN."/Segmentation/{$folder}/{$name}")->first();

    return $artifact?->isStored() ? Storage::disk('outputs')->get($artifact->storage_path) : null;
}

function syncCrops(ExtractJobImage $image): void
{
    app(ComponentCropService::class)->sync($image->fresh());
}

it('leaves crops of untouched model components alone, and does nothing when HerbaScan saved no outputs', function () {
    [$job, $image, $uploads] = cropSheet();

    syncCrops($image);
    expect(cropBytes($job, 'Leaves', 'a__leaf_whole_50-50-150-150.jpg'))->toBe('ORIGINAL')
        ->and(cropBytes($job, 'PlantComponents', 'a__flower_one_200-100-300-200.jpg'))->toBe('ORIGINAL');

    $job->artifacts()->get()->each->delete();
    syncCrops($image);
    expect($job->artifacts()->count())->toBe(0);

    File::deleteDirectory($uploads);
});

it('rebuilds the crop of a reshaped outline, white outside the polygon', function () {
    [$job, $image, $uploads] = cropSheet();
    $image->components()->where('class_id', 0)->update(['polygon' => json_encode([[60, 60], [140, 60], [100, 140]]), 'source' => 'human', 'status' => 'edited']);

    syncCrops($image);

    $crop = imagecreatefromstring(cropBytes($job, 'Leaves', 'a__leaf_whole_50-50-150-150.jpg'));
    // bounding box (60..140 x 60..140) plus 2 px each side
    expect([imagesx($crop), imagesy($crop)])->toBe([85, 85]);
    $at = fn (int $x, int $y) => imagecolorsforindex($crop, imagecolorat($crop, $x, $y));
    expect($at(0, 0)['red'])->toBeGreaterThan(240)->and($at(0, 0)['green'])->toBeGreaterThan(240) // outside: white
        ->and($at(42, 30)['red'])->toBeGreaterThan(190)->and($at(42, 30)['green'])->toBeLessThan(70); // inside: the sheet

    File::deleteDirectory($uploads);
});

it('removes the crop of a deleted component and rebuilds it when the component is restored', function () {
    [$job, $image, $uploads] = cropSheet();
    $flower = $image->components()->where('class_id', 5)->first();

    $flower->update(['status' => 'deleted']);
    syncCrops($image);
    expect(cropBytes($job, 'PlantComponents', 'a__flower_one_200-100-300-200.jpg'))->toBeNull()
        ->and($job->artifacts()->count())->toBe(1)
        ->and(Storage::disk('outputs')->allFiles())->toHaveCount(1);

    $flower->update(['status' => 'pending']);
    syncCrops($image);
    expect(cropBytes($job, 'PlantComponents', 'a__flower_one_200-100-300-200.jpg'))->toStartWith("\xFF\xD8");

    File::deleteDirectory($uploads);
});

it('moves a crop to the right folder and label when the component changes class', function () {
    [$job, $image, $uploads] = cropSheet();
    $image->components()->where('class_id', 0)->update(['class_id' => 5, 'class_name' => 'flower_one', 'source' => 'human', 'status' => 'edited']);

    syncCrops($image);

    expect(cropBytes($job, 'Leaves', 'a__leaf_whole_50-50-150-150.jpg'))->toBeNull()
        ->and(cropBytes($job, 'PlantComponents', 'a__flower_one_50-50-150-150.jpg'))->toStartWith("\xFF\xD8");

    File::deleteDirectory($uploads);
});

it('keeps the old crops when the sheet is not the analysed size', function () {
    [$job, $image, $uploads] = cropSheet();
    $image->components()->where('class_id', 0)->update(['source' => 'human', 'status' => 'edited']);
    $image->update(['analysis_width' => 800]);

    syncCrops($image);

    expect(cropBytes($job, 'Leaves', 'a__leaf_whole_50-50-150-150.jpg'))->toBe('ORIGINAL');

    File::deleteDirectory($uploads);
});

it('queues a crop sync when a component is deleted', function () {
    [$job, $image, $uploads] = cropSheet();
    Queue::fake();
    $component = $image->components()->where('class_id', 5)->first();

    $this->actingAs($job->user ?? User::find($job->user_id))
        ->deleteJson("/api/segmentation-review/{$job->external_job_id}/images/{$image->image_id}/components/{$component->component_id}")
        ->assertOk();

    Queue::assertPushed(SyncComponentCropsJob::class);

    File::deleteDirectory($uploads);
});
