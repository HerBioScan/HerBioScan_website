<?php

namespace App\Services;

use App\Models\ExtractJob;
use App\Models\ExtractJobComponent;
use App\Models\ExtractJobImage;
use App\Models\PlantMeasurement;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Loads Herbascan's per-image Data/Components/<filename>.json files into
 * extract_job_components so the review page can show every segmented component.
 *
 * Idempotent per sheet: once an image has components_imported_at, a replayed
 * callback never touches its components again, so review status survives.
 */
class ComponentIngestService
{
    /** Numeric component fields copied 1:1 from the JSON document. */
    private const COMPONENT_NUMBERS = [
        'detector_score', 'segmentation_score',
        'area_px', 'perimeter_px', 'long_px', 'short_px', 'aspect_ratio', 'rotate_angle',
        'area_cm2', 'perimeter_cm', 'long_cm', 'short_cm',
    ];

    /** How far (as a fraction) a component's area may differ from its measurement's: the polygon is a little simpler than the mask. */
    private const AREA_TOLERANCE = 0.03;

    public function __construct(private readonly HerbascanService $herbascan) {}

    /**
     * The entries of a callback's result_files that are components documents.
     * result_files also lists CSVs, images and other JSON, so filter by location.
     *
     * @return string[]
     */
    public static function componentFiles(mixed $resultFiles): array
    {
        if (! is_array($resultFiles)) {
            return [];
        }

        return array_values(array_filter($resultFiles, static function ($file) {
            if (! is_string($file)) {
                return false;
            }
            $path = '/'.ltrim(str_replace('\\', '/', $file), '/');

            return str_contains($path, '/Data/Components/') && strtolower(substr($path, -5)) === '.json';
        }));
    }

    /**
     * @param  string[]  $resultFiles  already filtered with componentFiles()
     * @return array{images:int, components:int, skipped:int, failed:int}
     */
    public function ingest(ExtractJob $job, array $resultFiles): array
    {
        $summary = ['images' => 0, 'components' => 0, 'skipped' => 0, 'failed' => 0];
        $images = $job->images()->get();

        foreach (self::componentFiles($resultFiles) as $file) {
            try {
                $document = $this->fetchDocument($job, $file);

                $image = is_array($document) ? $this->matchImage($images, (string) ($document['filename'] ?? '')) : null;

                if ($image === null) {
                    Log::warning('ComponentIngestService: no job image matches components file', [
                        'job_id' => $job->external_job_id,
                        'file' => $file,
                    ]);
                    $summary['skipped']++;

                    continue;
                }

                if ($image->components_imported_at !== null) {
                    $summary['skipped']++;

                    continue;
                }

                $summary['components'] += $this->store($image, $document);
                $summary['images']++;
            } catch (\Throwable $e) {
                Log::error('ComponentIngestService: failed to ingest components file', [
                    'job_id' => $job->external_job_id,
                    'file' => $file,
                    'error' => $e->getMessage(),
                ]);
                $summary['failed']++;
            }
        }

        if ($summary['images'] > 0) {
            try {
                $this->linkUnnamedLeaves($job);
            } catch (\Throwable $e) {
                Log::error('ComponentIngestService: linking unnamed leaves failed', [
                    'job_id' => $job->external_job_id,
                    'error' => $e->getMessage(),
                ]);
            }

            // Herbascan's measurement rows arrive without a component_type; the class (leaf_whole,
            // leaf_partial, ...) is only known now that the components are stored and linked by leaf_name.
            try {
                PlantMeasurement::fillComponentTypes($job->getKey());
            } catch (\Throwable $e) {
                Log::error('ComponentIngestService: filling measurement component types failed', [
                    'job_id' => $job->external_job_id,
                    'error' => $e->getMessage(),
                ]);
            }
        }

        return $summary;
    }

    /**
     * Herbascan sometimes sends a leaf component without its leaf_name (e.g. two overlapping masks of
     * one leaf: both are measured, only one component carries its name). That component then has no
     * class in the measurements table, and deleting it would not remove its measurement. Link each such
     * component to the unclaimed measurement of the same sheet: first the one whose name ends in the
     * component's own box ("<sheet>__leaf_x1-y1-x2-y2"), failing that the one with (nearly) the same area.
     *
     * @return int the number of components linked
     */
    public function linkUnnamedLeaves(ExtractJob $job): int
    {
        $components = ExtractJobComponent::whereIn('image_id', $job->images()->select('image_id'))
            ->get(['component_id', 'image_id', 'leaf_name', 'class_name', 'area_cm2', 'bbox_xyxy']);
        $claimed = $components->pluck('leaf_name')->filter()->all();

        $free = PlantMeasurement::where('job_id', $job->getKey())->get(['component_name', 'area'])
            ->reject(fn ($m) => in_array($m->component_name, $claimed, true) || (float) $m->area <= 0)
            ->values();
        if ($free->isEmpty()) {
            return 0;
        }

        $stems = $job->images()->get(['image_id', 'original_filename'])
            ->mapWithKeys(fn ($image) => [$image->image_id => pathinfo((string) $image->original_filename, PATHINFO_FILENAME)]);

        $linked = 0;
        $unnamed = $components->filter(fn ($c) => $c->leaf_name === null && str_starts_with((string) $c->class_name, 'leaf') && (float) $c->area_cm2 > 0);
        foreach ($unnamed as $component) {
            $stem = (string) ($stems[$component->image_id] ?? '');
            $best = null;
            $bestDiff = self::AREA_TOLERANCE;
            $box = is_array($component->bbox_xyxy) && count($component->bbox_xyxy) === 4
                ? implode('-', array_map('intval', $component->bbox_xyxy))
                : null;

            foreach ($free as $i => $measurement) {
                // a measurement name is "<sheet name>__leaf_<box>"; it must belong to this component's sheet
                $sheet = explode('__leaf_', $measurement->component_name)[0];
                if ($stem === '' || (! str_contains($stem, $sheet) && ! str_contains($sheet, $stem))) {
                    continue;
                }
                if ($box !== null && str_ends_with($measurement->component_name, '__leaf_'.$box)) {
                    $best = $i;
                    break;
                }
                $diff = abs((float) $measurement->area - (float) $component->area_cm2) / (float) $measurement->area;
                if ($diff <= $bestDiff) {
                    $best = $i;
                    $bestDiff = $diff;
                }
            }

            if ($best !== null) {
                ExtractJobComponent::where('component_id', $component->component_id)
                    ->update(['leaf_name' => $free[$best]->component_name]);
                $free->forget($best);
                $linked++;
            }
        }

        return $linked;
    }

    /** One components document from Herbascan, decoded. Throws on a failed download or invalid JSON. */
    public function fetchDocument(ExtractJob $job, string $file): mixed
    {
        return json_decode(
            $this->herbascan->downloadResultFile($job->external_job_id, $file)->body(),
            true,
            512,
            JSON_THROW_ON_ERROR,
        );
    }

    /** The job image a components document belongs to, by the filename inside the document. */
    public function matchImage($images, string $filename): ?ExtractJobImage
    {
        if ($filename === '') {
            return null;
        }

        return $images->firstWhere('original_filename', $filename)
            ?? $images->first(fn (ExtractJobImage $image) => basename((string) $image->original_filename) === basename($filename));
    }

    /**
     * One components-document entry as an extract_job_components row (source model, status pending),
     * or null when it has no usable polygon.
     *
     * @return array<string, mixed>|null
     */
    public static function componentRow(mixed $component): ?array
    {
        if (! is_array($component) || ! is_array($component['polygon'] ?? null) || count($component['polygon']) < 3) {
            return null;
        }

        $row = [
            'class_id' => isset($component['class_id']) ? (int) $component['class_id'] : null,
            'class_name' => $component['class_name'] ?? null,
            'bbox_xyxy' => is_array($component['bbox_xyxy'] ?? null) ? $component['bbox_xyxy'] : null,
            'polygon' => $component['polygon'],
            'leaf_name' => $component['leaf_name'] ?? null,
            'source' => 'model',
            'status' => 'pending',
        ];
        foreach (self::COMPONENT_NUMBERS as $field) {
            $row[$field] = isset($component[$field]) && is_numeric($component[$field]) ? (float) $component[$field] : null;
        }

        return $row;
    }

    /**
     * Insert one sheet's components and mark it imported. Returns the component count.
     *
     * @param  array<string, mixed>  $document
     */
    private function store(ExtractJobImage $image, array $document): int
    {
        $rows = array_values(array_filter(array_map(
            static fn ($component) => self::componentRow($component),
            $document['components'] ?? [],
        )));

        $pxPerCm = isset($document['px_per_cm']) && is_numeric($document['px_per_cm']) && $document['px_per_cm'] > 0
            ? (float) $document['px_per_cm']
            : null;

        DB::transaction(function () use ($image, $document, $rows, $pxPerCm) {
            $image->components()->createMany($rows);

            $image->update([
                'review_status' => 'pending',
                'px_per_cm' => $pxPerCm,
                'px_per_cm_source' => $pxPerCm !== null ? 'ruler' : null,
                'px_per_cm_detected' => $pxPerCm,
                'analysis_width' => isset($document['width']) ? (int) $document['width'] : null,
                'analysis_height' => isset($document['height']) ? (int) $document['height'] : null,
                'dropped_detections' => is_array($document['dropped'] ?? null) ? $document['dropped'] : [],
                'components_imported_at' => now(),
            ]);
        });

        return count($rows);
    }
}
