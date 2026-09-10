<?php

namespace App\Http\Controllers;

use App\Models\PcdAnnotation;
use App\Models\PcdImage;
use App\Services\PcdInferenceService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Intervention\Image\Drivers\Gd\Driver;
use Intervention\Image\ImageManager;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use ZipArchive;

/**
 * Fixed PCD (Plant Component Detector) class list, matching
 * herbascan/detection/detectors.py's PLANT_CLASSES in the Herbascan repo.
 */
class PcdAnnotationController extends Controller
{
    private const DISPLAY_MAX_DIMENSION = 2500;

    private const THUMBNAIL_WIDTH = 400;

    /**
     * List uploaded PCD images, for the PCD tab of the manual-annotation page.
     */
    public function index(): JsonResponse
    {
        $images = PcdImage::query()
            ->withCount('annotations')
            ->latest()
            ->get()
            ->map(fn (PcdImage $image) => [
                'id' => $image->image_id,
                'originalFilename' => $image->original_filename,
                'uploadFolder' => $image->upload_folder,
                'thumbnailUrl' => $image->thumbnail_path
                    ? Storage::disk('s3')->temporaryUrl($image->thumbnail_path, now()->addMinutes(15))
                    : null,
                'width' => $image->width,
                'height' => $image->height,
                'split' => $image->split,
                'annotationCount' => $image->annotations_count,
                'createdAt' => $image->created_at?->format('d/m/Y H:i'),
            ]);

        return response()->json(['images' => $images]);
    }

    /**
     * Upload a new raw training image, optionally with annotations drawn
     * locally before upload (the "annotate offline, upload when ready" PCD
     * flow) — the same shape/rules as saveAnnotations(), just JSON-encoded
     * into a form field since this is a multipart request.
     */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            // Full-resolution herbarium sheet scans can be large; capped just
            // under PHP's upload_max_filesize/post_max_size (40M in this env).
            'image' => ['required', 'image', 'max:38000'],
            // Relative folder path from webkitRelativePath, e.g.
            // "batch_2026-09/site_a" — absent for the plain multi-file picker.
            'upload_folder' => ['nullable', 'string', 'max:255'],
            'annotations' => ['nullable', 'string'],
        ]);

        $file = $validated['image'];
        assert($file instanceof UploadedFile);

        $annotationBoxes = [];
        if (! empty($validated['annotations'])) {
            $decoded = json_decode($validated['annotations'], true);
            if (! is_array($decoded)) {
                return response()->json(['message' => 'Invalid annotations payload.'], 422);
            }

            $annotationValidator = validator(['boxes' => $decoded], [
                'boxes' => ['array'],
                'boxes.*.class_id' => ['required', 'integer', 'between:0,10'],
                'boxes.*.x_center' => ['required', 'numeric', 'between:0,1'],
                'boxes.*.y_center' => ['required', 'numeric', 'between:0,1'],
                'boxes.*.width' => ['required', 'numeric', 'between:0,1'],
                'boxes.*.height' => ['required', 'numeric', 'between:0,1'],
            ]);
            if ($annotationValidator->fails()) {
                return response()->json([
                    'message' => 'Invalid annotations payload.',
                    'errors' => $annotationValidator->errors(),
                ], 422);
            }

            $annotationBoxes = $decoded;
        }

        // GD decodes the full raster into memory (width x height x 4 bytes);
        // a large herbarium scan can exceed the default 128M limit on its
        // own, before the display/thumbnail resizes even run. Scoped bump +
        // restore, same pattern as UploadStorageService::generateThumbnail().
        $previousLimit = ini_get('memory_limit');
        ini_set('memory_limit', '1024M');

        try {
            $manager = new ImageManager(new Driver);
            $decoded = $manager->read($file->getRealPath());
            $width = $decoded->width();
            $height = $decoded->height();

            $storedFilename = (string) Str::uuid().'.'.($file->extension() ?: 'jpg');

            $originalPath = $file->storeAs('pcd-images/originals', $storedFilename, 's3');

            if (! is_string($originalPath) || $originalPath === '') {
                return response()->json(['message' => 'Failed to store the uploaded image.'], 500);
            }

            $displayPath = 'pcd-images/display/'.$storedFilename;
            Storage::disk('s3')->put(
                $displayPath,
                $decoded->scaleDown(width: self::DISPLAY_MAX_DIMENSION, height: self::DISPLAY_MAX_DIMENSION)->toJpeg(quality: 90)->toString(),
            );

            $thumbnailPath = 'pcd-images/thumbnails/'.$storedFilename;
            Storage::disk('s3')->put(
                $thumbnailPath,
                $decoded->scaleDown(width: self::THUMBNAIL_WIDTH)->toJpeg(quality: 85)->toString(),
            );
        } finally {
            ini_set('memory_limit', $previousLimit);
        }

        $image = DB::transaction(function () use ($validated, $originalPath, $displayPath, $thumbnailPath, $width, $height, $request, $file, $annotationBoxes) {
            $image = PcdImage::create([
                'original_filename' => $file->getClientOriginalName(),
                'upload_folder' => $validated['upload_folder'] ?? null,
                'storage_path' => $originalPath,
                'display_path' => $displayPath,
                'thumbnail_path' => $thumbnailPath,
                'width' => $width,
                'height' => $height,
                'uploaded_by' => $request->user()->user_id,
            ]);

            foreach ($annotationBoxes as $box) {
                $image->annotations()->create([
                    'class_id' => $box['class_id'],
                    'x_center' => $box['x_center'],
                    'y_center' => $box['y_center'],
                    'width' => $box['width'],
                    'height' => $box['height'],
                    'annotator_id' => $request->user()->user_id,
                ]);
            }

            return $image;
        });

        return response()->json([
            'message' => 'Image uploaded.',
            'id' => $image->image_id,
            'image' => [
                'id' => $image->image_id,
                'originalFilename' => $image->original_filename,
                'uploadFolder' => $image->upload_folder,
                'thumbnailUrl' => $thumbnailPath
                    ? Storage::disk('s3')->temporaryUrl($thumbnailPath, now()->addMinutes(15))
                    : null,
                'width' => $image->width,
                'height' => $image->height,
                'split' => $image->split,
                'annotationCount' => count($annotationBoxes),
                'createdAt' => $image->created_at?->format('d/m/Y H:i'),
            ],
        ]);
    }

    /**
     * Return image URLs and any saved annotations, for the editor to load.
     */
    public function show(PcdImage $image): JsonResponse
    {
        return response()->json([
            'id' => $image->image_id,
            'originalFilename' => $image->original_filename,
            'width' => $image->width,
            'height' => $image->height,
            'split' => $image->split,
            'displayUrl' => Storage::disk('s3')->temporaryUrl($image->display_path ?? $image->storage_path, now()->addMinutes(15)),
            'annotations' => $image->annotations()->get()->map(fn (PcdAnnotation $annotation) => [
                'id' => $annotation->annotation_id,
                'classId' => $annotation->class_id,
                'xCenter' => (float) $annotation->x_center,
                'yCenter' => (float) $annotation->y_center,
                'width' => (float) $annotation->width,
                'height' => (float) $annotation->height,
            ]),
        ]);
    }

    /**
     * Run PCD inference on this image and return raw (unsaved) detections,
     * normalized to the same [0,1] shape as saved annotations.
     */
    public function infer(PcdImage $image, PcdInferenceService $inference): JsonResponse
    {
        $contents = Storage::disk('s3')->get($image->storage_path);

        $detections = $inference->detect($contents, $image->original_filename);

        $boxes = array_map(function (array $detection) use ($image) {
            $boxWidth = ($detection['x2'] - $detection['x1']) / $image->width;
            $boxHeight = ($detection['y2'] - $detection['y1']) / $image->height;

            return [
                'classId' => $detection['class_id'],
                'xCenter' => ($detection['x1'] / $image->width) + ($boxWidth / 2),
                'yCenter' => ($detection['y1'] / $image->height) + ($boxHeight / 2),
                'width' => $boxWidth,
                'height' => $boxHeight,
            ];
        }, $detections);

        return response()->json(['boxes' => $boxes]);
    }

    /**
     * Replace the full set of saved annotations for this image.
     */
    public function saveAnnotations(Request $request, PcdImage $image): JsonResponse
    {
        $validated = $request->validate([
            'boxes' => ['required', 'array'],
            'boxes.*.class_id' => ['required', 'integer', 'between:0,10'],
            'boxes.*.x_center' => ['required', 'numeric', 'between:0,1'],
            'boxes.*.y_center' => ['required', 'numeric', 'between:0,1'],
            'boxes.*.width' => ['required', 'numeric', 'between:0,1'],
            'boxes.*.height' => ['required', 'numeric', 'between:0,1'],
        ]);

        DB::transaction(function () use ($validated, $image, $request) {
            $image->annotations()->delete();

            foreach ($validated['boxes'] as $box) {
                $image->annotations()->create([
                    'class_id' => $box['class_id'],
                    'x_center' => $box['x_center'],
                    'y_center' => $box['y_center'],
                    'width' => $box['width'],
                    'height' => $box['height'],
                    'annotator_id' => $request->user()->user_id,
                ]);
            }
        });

        return response()->json(['message' => 'Annotations saved.']);
    }

    /**
     * Assign this image's train/val/test split.
     */
    public function updateSplit(Request $request, PcdImage $image): JsonResponse
    {
        $validated = $request->validate([
            'split' => ['nullable', 'in:train,val,test'],
        ]);

        $image->update(['split' => $validated['split'] ?? null]);

        return response()->json(['message' => 'Split updated.']);
    }

    /**
     * Assign the same train/val/test split to a checkbox-selected batch of
     * images in one request, instead of one PATCH per image.
     */
    public function bulkUpdateSplit(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'ids' => ['required', 'array', 'min:1'],
            'ids.*' => ['integer'],
            'split' => ['nullable', 'in:train,val,test'],
        ]);

        $updated = PcdImage::whereIn('image_id', $validated['ids'])
            ->update(['split' => $validated['split'] ?? null]);

        return response()->json(['message' => "Updated split for {$updated} image(s)."]);
    }

    /**
     * Delete an uploaded image, its stored files, and its annotations.
     */
    public function destroy(PcdImage $image): JsonResponse
    {
        foreach ([$image->storage_path, $image->display_path, $image->thumbnail_path] as $path) {
            if ($path) {
                Storage::disk('s3')->delete($path);
            }
        }

        $image->delete();

        return response()->json(['message' => 'Image deleted.']);
    }

    /**
     * Delete a checkbox-selected batch of images (and their files/annotations)
     * in one request.
     */
    public function bulkDestroy(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'ids' => ['required', 'array', 'min:1'],
            'ids.*' => ['integer'],
        ]);

        $images = PcdImage::whereIn('image_id', $validated['ids'])->get();

        foreach ($images as $image) {
            foreach ([$image->storage_path, $image->display_path, $image->thumbnail_path] as $path) {
                if ($path) {
                    Storage::disk('s3')->delete($path);
                }
            }
        }

        PcdImage::whereIn('image_id', $images->pluck('image_id'))->delete();

        return response()->json(['message' => 'Deleted '.$images->count().' image(s).']);
    }

    /**
     * Randomly assign train/val/test (80/10/10) to every currently-unassigned
     * image — unlike a naive "split whatever's unassigned 80/10/10", this
     * looks at the counts already assigned first and only tops up whichever
     * split is furthest below its target share of the *combined* (existing +
     * new) total. Already-assigned images are never touched or reassigned.
     */
    public function autoSplit(): JsonResponse
    {
        $unassigned = PcdImage::whereNull('split')->get();

        if ($unassigned->isEmpty()) {
            return response()->json(['message' => 'No unassigned images to split.'], 422);
        }

        $existingCounts = [
            'train' => PcdImage::where('split', 'train')->count(),
            'val' => PcdImage::where('split', 'val')->count(),
            'test' => PcdImage::where('split', 'test')->count(),
        ];

        $ratios = ['train' => 0.8, 'val' => 0.1, 'test' => 0.1];
        $combinedTotal = array_sum($existingCounts) + $unassigned->count();
        $targets = self::largestRemainderApportion($combinedTotal, $ratios);

        $needed = [];
        foreach ($ratios as $split => $ratio) {
            $needed[$split] = max(0, $targets[$split] - $existingCounts[$split]);
        }

        // Existing assignments can already exceed their target share (e.g. a
        // prior manual batch skewed heavily toward one split) — in that case
        // $needed undershoots the actual unassigned count. Top up the gap
        // using the same ratio over just the unassigned images, so nothing
        // is left unassigned.
        $shortfall = $unassigned->count() - array_sum($needed);
        if ($shortfall > 0) {
            $topUp = self::largestRemainderApportion($shortfall, $ratios);
            foreach ($ratios as $split => $ratio) {
                $needed[$split] += $topUp[$split];
            }
        }

        $shuffled = $unassigned->shuffle()->values();
        $cursor = 0;
        $idsBySplit = ['train' => [], 'val' => [], 'test' => []];

        foreach (array_keys($ratios) as $split) {
            $count = min($needed[$split], $shuffled->count() - $cursor);
            for ($i = 0; $i < $count; $i++) {
                $idsBySplit[$split][] = $shuffled[$cursor]->image_id;
                $cursor++;
            }
        }

        DB::transaction(function () use ($idsBySplit) {
            foreach ($idsBySplit as $split => $ids) {
                if ($ids !== []) {
                    PcdImage::whereIn('image_id', $ids)->update(['split' => $split]);
                }
            }
        });

        return response()->json([
            'message' => sprintf(
                'Auto-split %d image(s): %d train, %d val, %d test (existing assignments left untouched).',
                $cursor,
                count($idsBySplit['train']),
                count($idsBySplit['val']),
                count($idsBySplit['test']),
            ),
        ]);
    }

    /**
     * Hamilton's largest-remainder apportionment: splits $total into buckets
     * by $ratios (which should sum to 1.0) such that every bucket gets at
     * least its floor share and the leftover units (from rounding) go to
     * whichever buckets had the largest fractional remainder — the buckets
     * always sum to exactly $total, unlike naively rounding each share.
     *
     * @param  array<string, float>  $ratios
     * @return array<string, int>
     */
    private static function largestRemainderApportion(int $total, array $ratios): array
    {
        $raw = array_map(fn (float $ratio) => $total * $ratio, $ratios);
        $floors = array_map('intval', $raw);
        $remainder = $total - array_sum($floors);

        $remainders = [];
        foreach (array_keys($ratios) as $key) {
            $remainders[$key] = $raw[$key] - $floors[$key];
        }
        arsort($remainders);

        foreach (array_slice(array_keys($remainders), 0, $remainder) as $key) {
            $floors[$key]++;
        }

        return $floors;
    }

    /**
     * Download a YOLO-format images/+labels/ tree as a zip, split into
     * train/val/test folders. Images with no assigned split, or with no
     * annotations yet, are excluded.
     */
    public function export(): BinaryFileResponse|JsonResponse
    {
        $images = PcdImage::query()
            ->whereNotNull('split')
            ->has('annotations')
            ->with('annotations')
            ->get();

        if ($images->isEmpty()) {
            return response()->json([
                'message' => 'Nothing to export yet — assign a split and add at least one annotation to an image first.',
            ], 422);
        }

        $tmpDir = storage_path('app/tmp');
        if (! is_dir($tmpDir)) {
            mkdir($tmpDir, 0755, true);
        }

        $zipPath = $tmpDir.'/pcd-yolo-export-'.now()->format('Ymd-His').'-'.Str::random(8).'.zip';

        $zip = new ZipArchive;
        $zip->open($zipPath, ZipArchive::CREATE | ZipArchive::OVERWRITE);

        foreach ($images as $image) {
            $extension = pathinfo($image->storage_path, PATHINFO_EXTENSION) ?: 'jpg';
            $contents = Storage::disk('s3')->get($image->storage_path);

            if ($contents === null) {
                continue;
            }

            $zip->addFromString("images/{$image->split}/{$image->image_id}.{$extension}", $contents);

            $lines = $image->annotations->map(fn (PcdAnnotation $annotation) => sprintf(
                '%d %.6f %.6f %.6f %.6f',
                $annotation->class_id,
                $annotation->x_center,
                $annotation->y_center,
                $annotation->width,
                $annotation->height,
            ))->implode("\n");

            $zip->addFromString("labels/{$image->split}/{$image->image_id}.txt", $lines);
        }

        $zip->close();

        return response()
            ->download($zipPath, 'pcd-yolo-export-'.now()->format('Ymd-His').'.zip')
            ->deleteFileAfterSend(true);
    }
}
