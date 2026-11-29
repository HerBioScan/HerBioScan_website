<?php

namespace App\Services;

use App\Models\ExtractJobComponent;
use App\Models\PlantMeasurement;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/**
 * Species / sheet level views of plant_measurements.
 *
 * component_type is the pipeline's class (leaf_whole, leaf_partial, ...). Rows written before the
 * type was filled in, or by older seeders, are read through COALESCE(component_type, the matching
 * component's class), and the legacy name whole_leaf is folded into leaf_whole, so every reader sees
 * one vocabulary.
 *
 * Size statistics are only computed for SIZE_TYPES. A partial leaf is measured on its visible part
 * only, so averaging it with whole leaves would bias every figure; it is counted, nothing more.
 *
 * Every public method takes $verifiedOnly: keep only measurements whose component a reviewer
 * confirmed or edited (never pending, never deleted). Off by default.
 */
class PlantMeasurementAggregationService
{
    /** Types whose perimeter / area / aspect ratio are meaningful as a size. */
    public const SIZE_TYPES = ['leaf_whole', 'blade', 'petiole'];

    /** extract_job_components.status values that count as reviewed. */
    public const VERIFIED_STATUSES = ['confirmed', 'edited'];

    private const FIELDS = ['perimeter', 'area', 'aspect_ratio'];

    /** The canonical type of a measurement row: its own, else its component's class; whole_leaf -> leaf_whole. */
    private const TYPE_SQL = "CASE COALESCE(pm.component_type, comp.class_name) WHEN 'whole_leaf' THEN 'leaf_whole' ELSE COALESCE(pm.component_type, comp.class_name) END";

    /** aspect_ratio is a string column; anything that is not a plain number becomes NULL instead of an error. */
    private const ASPECT_SQL = "CASE WHEN pm.aspect_ratio ~ '^-?[0-9]+([.][0-9]+)?$' THEN pm.aspect_ratio::double precision END";

    /**
     * Species-wide statistics, grouped by component_type, for each given plant_id.
     *
     * @param  array<int>  $plantIds
     * @return array<int, array<string, array<string, int|float|null>>>
     */
    public function averagesByPlantIds(array $plantIds, bool $verifiedOnly = false): array
    {
        if (empty($plantIds)) {
            return [];
        }

        return $this->rows(fn ($query) => $query->whereIn('hs.plant_id', $plantIds), $verifiedOnly)
            ->groupBy('plant_id')
            ->map(fn ($rows) => $this->statsByComponentType($rows))
            ->all();
    }

    /**
     * Per-sheet statistics, grouped by component_type, for each given sheet_id.
     *
     * @param  array<int>  $sheetIds
     * @return array<int, array<string, array<string, int|float|null>>>
     */
    public function averagesBySheetIds(array $sheetIds, bool $verifiedOnly = false): array
    {
        if (empty($sheetIds)) {
            return [];
        }

        return $this->rows(fn ($query) => $query->whereIn('hs.sheet_id', $sheetIds), $verifiedOnly)
            ->groupBy('sheet_id')
            ->map(fn ($rows) => $this->statsByComponentType($rows))
            ->all();
    }

    /**
     * Every measured component of each given sheet, one entry per leaf (not one per type).
     *
     * @param  array<int>  $sheetIds
     * @return array<int, list<array{component_type:string,component_name:?string,perimeter:?float,area:?float,aspect_ratio:?float,review_status:?string}>>
     */
    public function samplesBySheetIds(array $sheetIds, bool $verifiedOnly = false): array
    {
        if (empty($sheetIds)) {
            return [];
        }

        return $this->rows(fn ($query) => $query->whereIn('hs.sheet_id', $sheetIds), $verifiedOnly)
            ->sortBy([['component_type', 'asc'], ['component_name', 'asc']])
            ->groupBy('sheet_id')
            ->map(fn ($rows) => $rows->map(fn ($row) => [
                'component_type' => $row->component_type,
                'component_name' => $row->component_name,
                'perimeter' => $this->number($row->perimeter),
                'area' => $this->number($row->area),
                'aspect_ratio' => $this->number($row->aspect_ratio),
                'review_status' => $row->review_status,
            ])->values()->all())
            ->all();
    }

    /**
     * Every pipeline-segmented leaf of one species, one entry per component, with the sheet it sits on.
     * The numbers (area, perimeter, aspect_ratio) are the leaf's plant_measurements row, Herbascan's
     * mask-based measurement, joined by component_name = leaf_name within the job: the same values the
     * species averages use. The component's polygon is only for drawing the leaf; its own area is
     * returned as outline_area only to show where the outline and the mask disagree. A leaf with no
     * measurement row has measurement_id and the three numbers null.
     * Deleted components never appear; $verifiedOnly keeps confirmed and edited ones.
     *
     * @return Collection<int, object> component_type, measurement_id, area, perimeter, aspect_ratio (the stats
     *                                 fields) plus outline_area, sheet_id, country, region, locality,
     *                                 collection_date, component_id, leaf_name, review_status,
     *                                 external_job_id, image_id, analysis_width, analysis_height, px_per_cm
     */
    public function leavesForPlant(int $plantId, bool $verifiedOnly = false, bool $withPartial = false): Collection
    {
        $types = $withPartial ? ['leaf_whole', 'leaf_partial'] : ['leaf_whole'];

        // the newest row if a leaf was ever measured twice (rows are updated in place, so normally one)
        $measurements = DB::table('plant_measurements')
            ->selectRaw('DISTINCT ON (job_id, component_name) job_id, component_name, measurement_id, area, perimeter, aspect_ratio')
            ->orderBy('job_id')
            ->orderBy('component_name')
            ->orderByDesc('measurement_id');

        return DB::table('extract_job_components as c')
            ->join('extract_job_images as img', 'img.image_id', '=', 'c.image_id')
            ->join('extract_jobs as j', 'j.job_id', '=', 'img.job_id')
            ->join('herbarium_sheets as hs', 'hs.source_image_id', '=', 'img.image_id')
            ->leftJoinSub($measurements, 'pm', fn ($join) => $join
                ->on('pm.job_id', '=', 'j.job_id')
                ->on('pm.component_name', '=', 'c.leaf_name'))
            ->where('hs.plant_id', $plantId)
            ->whereIn('c.class_name', $types)
            ->where('c.status', '!=', 'deleted')
            ->when($verifiedOnly, fn ($query) => $query->whereIn('c.status', self::VERIFIED_STATUSES))
            ->selectRaw('c.class_name as component_type, pm.measurement_id, pm.area, pm.perimeter, '.self::ASPECT_SQL.' as aspect_ratio, c.area_cm2 as outline_area, '
                .'hs.sheet_id, hs.country, hs.region, hs.locality, hs.collection_date, c.component_id, c.leaf_name, c.status as review_status, '
                .'j.external_job_id, img.image_id, img.analysis_width, img.analysis_height, img.px_per_cm')
            ->orderBy('hs.sheet_id')
            ->orderBy('c.component_id')
            ->get();
    }

    /**
     * The records the leaf cutouts are drawn from (leaf-comparison.tsx), one per leaf of leavesForPlant(),
     * largest measured area first: the leaf's own measurement, its sheet's country / region / locality
     * and its polygon, scale and image frame. Shared by the species page and the species compare page.
     *
     * @return list<array<string, mixed>>
     */
    public function leafRecords(Collection $leaves): array
    {
        $label = fn ($leaf, string $field) => trim((string) $leaf->{$field}) ?: null;
        $polygons = ExtractJobComponent::whereIn('component_id', $leaves->pluck('component_id'))
            ->get(['component_id', 'polygon'])
            ->mapWithKeys(fn ($component) => [$component->component_id => $component->polygon]);

        return $leaves->map(fn ($leaf) => [
            'component_id' => (int) $leaf->component_id,
            'sheet_id' => (int) $leaf->sheet_id,
            'component_type' => $leaf->component_type,
            'country' => $label($leaf, 'country'),
            'region' => $label($leaf, 'region'),
            'locality' => $leaf->locality,
            'collection_year' => $leaf->collection_date ? Carbon::parse($leaf->collection_date)->year : null,
            // Herbascan's mask-based measurement; null when the leaf has none (it is shown, not counted)
            'measured' => $leaf->measurement_id !== null,
            // measured area over the area of the drawn outline: far from 1 where the outline is only part of the mask
            'outline_ratio' => $leaf->area !== null && (float) $leaf->outline_area > 0 ? round((float) $leaf->area / (float) $leaf->outline_area, 2) : null,
            'area_cm2' => $leaf->area === null ? null : (float) $leaf->area,
            'perimeter_cm' => $leaf->perimeter === null ? null : (float) $leaf->perimeter,
            'aspect_ratio' => $leaf->aspect_ratio === null ? null : (float) $leaf->aspect_ratio,
            'review_status' => $leaf->review_status,
            'polygon' => $polygons[$leaf->component_id] ?? null,
            'image_url' => route('segmentation.review.image', ['externalJobId' => $leaf->external_job_id, 'imageId' => $leaf->image_id], false),
            'frame_width' => $leaf->analysis_width === null ? null : (int) $leaf->analysis_width,
            'frame_height' => $leaf->analysis_height === null ? null : (int) $leaf->analysis_height,
            'px_per_cm' => $leaf->px_per_cm === null ? null : (float) $leaf->px_per_cm,
        ])->sortByDesc(fn ($leaf) => $leaf['area_cm2'] ?? -1)->values()->all();
    }

    /** Leaves that stand for a group (Panel B default grid, Panel C cutouts). */
    public const REPRESENTATIVE_LEAVES = 4;

    /** A leaf whose outline area is further than this from the measured area is only a fragment of the leaf. */
    public const OUTLINE_TOLERANCE = 0.1;

    /**
     * Whole leaves that stand for a group of leaves from leavesForPlant(): measured, drawable, outline
     * matching the mask, the ones nearest the group's median measured area (mask-based), at most one per
     * sheet (specimen), up to $limit, largest first. The median is over every measured whole leaf of the
     * group, not only the drawable ones. Used by the species compare page and the leaf comparison's
     * default grid; the group statistics never use it.
     *
     * @return Collection<int, object>
     */
    public function representativeLeaves(Collection $leaves, int $limit = self::REPRESENTATIVE_LEAVES): Collection
    {
        $measured = $leaves->where('component_type', 'leaf_whole')->whereNotNull('measurement_id')->whereNotNull('area');
        if ($measured->isEmpty()) {
            return collect();
        }
        $median = (float) $measured->pluck('area')->map(fn ($area) => (float) $area)->median();

        return $measured
            ->filter(fn ($leaf) => (float) $leaf->outline_area > 0 && abs((float) $leaf->area / (float) $leaf->outline_area - 1) <= self::OUTLINE_TOLERANCE)
            ->sortBy(fn ($leaf) => abs((float) $leaf->area - $median))
            ->unique('sheet_id')
            ->take($limit)
            ->sortByDesc(fn ($leaf) => (float) $leaf->area)
            ->values();
    }

    /**
     * n, mean, SD, min and max of a group of leaves from leavesForPlant(), whole leaves only; partial
     * leaves are only counted. Same statistics, rounding and SD rule as the species averages. A leaf with
     * no measurement is not in them: leaves and sheets count the measured whole leaves, unmeasured the
     * whole leaves left out.
     *
     * @return array<string, int|float|null>
     */
    public function groupStatistics(Collection $leaves): array
    {
        $whole = $leaves->where('component_type', 'leaf_whole');
        $measured = $whole->whereNotNull('measurement_id');

        return [
            'leaves' => $measured->count(),
            'sheets' => $measured->pluck('sheet_id')->unique()->count(),
            'unmeasured' => $whole->count() - $measured->count(),
            'partial_leaves' => $leaves->where('component_type', 'leaf_partial')->count(),
        ] + ($this->statsByComponentType($measured)['leaf_whole'] ?? []);
    }

    /**
     * Min/max of the per-plant averages for each size type, across every species in the system (not
     * just a filtered page). Used to size the gallery's measurement-range sliders without pulling
     * every species' averages into PHP on every request.
     *
     * @return array<string, array{avg_perimeter: array{min:float,max:float}, avg_area: array{min:float,max:float}, avg_aspect_ratio: array{min:float,max:float}}>
     */
    public function globalBoundsByComponentType(bool $verifiedOnly = false): array
    {
        return Cache::remember(
            'species-gallery:measurement-bounds'.($verifiedOnly ? ':verified' : ''),
            now()->addMinutes(5),
            fn () => $this->computeGlobalBoundsByComponentType($verifiedOnly),
        );
    }

    private function computeGlobalBoundsByComponentType(bool $verifiedOnly): array
    {
        $perPlantAverages = $this->baseQuery($verifiedOnly)
            ->whereRaw(self::TYPE_SQL.' IN ('.implode(',', array_fill(0, count(self::SIZE_TYPES), '?')).')', self::SIZE_TYPES)
            ->selectRaw('hs.plant_id, '.self::TYPE_SQL.' as component_type, AVG(pm.perimeter) as avg_perimeter, AVG(pm.area) as avg_area, AVG('.self::ASPECT_SQL.') as avg_aspect_ratio')
            ->groupByRaw('hs.plant_id, '.self::TYPE_SQL);

        $rows = DB::query()
            ->fromSub($perPlantAverages, 't')
            ->selectRaw(
                'component_type,
                MIN(avg_perimeter) as min_perimeter, MAX(avg_perimeter) as max_perimeter,
                MIN(avg_area) as min_area, MAX(avg_area) as max_area,
                MIN(avg_aspect_ratio) as min_aspect_ratio, MAX(avg_aspect_ratio) as max_aspect_ratio',
            )
            ->groupBy('component_type')
            ->get();

        return $rows->mapWithKeys(fn ($row) => [
            $row->component_type => [
                'avg_perimeter' => ['min' => round((float) $row->min_perimeter, 2), 'max' => round((float) $row->max_perimeter, 2)],
                'avg_area' => ['min' => round((float) $row->min_area, 2), 'max' => round((float) $row->max_area, 2)],
                'avg_aspect_ratio' => ['min' => round((float) $row->min_aspect_ratio, 2), 'max' => round((float) $row->max_aspect_ratio, 2)],
            ],
        ])->all();
    }

    /**
     * Measurement rows joined to their species/sheet and to their component (for the review status).
     * A measurement belongs to the sheet of the image it was measured on, found in this order:
     *   1. the image of its matching component (job + leaf_name), the authoritative link;
     *   2. the image whose filename is the prefix of the measurement's name ("<stem>__leaf_..."), the
     *      way measurements.csv ties a row to a file;
     *   3. the job's only image, when it has just one.
     * A row of a multi-image job that none of these places is left out rather than credited to the
     * first image. Rows with no type at all (no own type, no component) cannot be classified either.
     */
    private function baseQuery(bool $verifiedOnly)
    {
        // At most one component per (job, leaf_name), so the join below can never multiply rows.
        $components = DB::table('extract_job_components as ejc')
            ->join('extract_job_images as ejci', 'ejci.image_id', '=', 'ejc.image_id')
            ->whereNotNull('ejc.leaf_name')
            ->selectRaw('DISTINCT ON (ejci.job_id, ejc.leaf_name) ejci.job_id, ejc.leaf_name, ejc.component_id, ejc.image_id, ejc.class_name, ejc.status')
            ->orderBy('ejci.job_id')
            ->orderBy('ejc.leaf_name')
            ->orderByDesc('ejc.component_id');

        $stem = "regexp_replace(original_filename, '\.[^.]+$', '')";
        $stems = DB::table('extract_job_images')
            ->selectRaw("DISTINCT ON (job_id, {$stem}) job_id, {$stem} as stem, image_id")
            ->orderBy('job_id')
            ->orderByRaw($stem)
            ->orderBy('image_id');

        $onlyImages = DB::table('extract_job_images')
            ->selectRaw('job_id, MIN(image_id) as image_id')
            ->groupBy('job_id')
            ->havingRaw('COUNT(*) = 1');

        return DB::table('plant_measurements as pm')
            ->leftJoinSub($components, 'comp', fn ($join) => $join
                ->on('comp.job_id', '=', 'pm.job_id')
                ->on('comp.leaf_name', '=', 'pm.component_name'))
            ->leftJoinSub($stems, 'named', fn ($join) => $join
                ->on('named.job_id', '=', 'pm.job_id')
                ->whereRaw("named.stem = split_part(pm.component_name, '__', 1)"))
            ->leftJoinSub($onlyImages, 'solo', 'solo.job_id', '=', 'pm.job_id')
            ->join('herbarium_sheets as hs', fn ($join) => $join
                ->whereRaw('hs.source_image_id = COALESCE(comp.image_id, named.image_id, solo.image_id)'))
            ->tap(fn ($query) => PlantMeasurement::withoutDeletedComponents($query, 'pm'))
            ->whereRaw('COALESCE(pm.component_type, comp.class_name) IS NOT NULL')
            ->when($verifiedOnly, fn ($query) => $query->whereIn('comp.status', self::VERIFIED_STATUSES));
    }

    private function rows(callable $constrain, bool $verifiedOnly): Collection
    {
        $query = $this->baseQuery($verifiedOnly)->selectRaw(
            'hs.plant_id, hs.sheet_id, '.self::TYPE_SQL.' as component_type, pm.component_name, pm.perimeter, pm.area, pm.aspect_ratio, comp.status as review_status',
        );

        return collect($constrain($query)->get());
    }

    /**
     * count for every type; mean, sample SD, min and max of perimeter / area / aspect ratio for the
     * size types only. A field with no numeric values is null, an SD needs at least two values.
     *
     * @return array<string, array<string, int|float|null>>
     */
    private function statsByComponentType(Collection $rows): array
    {
        return $rows->groupBy('component_type')
            ->map(function ($group, $type) {
                $stats = ['count' => $group->count()];

                if (! in_array($type, self::SIZE_TYPES, true)) {
                    return $stats;
                }

                foreach (self::FIELDS as $field) {
                    $values = $group->pluck($field)->map(fn ($v) => $this->number($v))->filter(fn ($v) => $v !== null)->values();
                    $n = $values->count();
                    $mean = $n > 0 ? $values->avg() : null;

                    $stats["avg_{$field}"] = $mean !== null ? round($mean, 2) : null;
                    $stats["sd_{$field}"] = $n > 1
                        ? round(sqrt($values->sum(fn ($v) => ($v - $mean) ** 2) / ($n - 1)), 2)
                        : null;
                    $stats["min_{$field}"] = $n > 0 ? round($values->min(), 2) : null;
                    $stats["max_{$field}"] = $n > 0 ? round($values->max(), 2) : null;
                }

                return $stats;
            })
            ->all();
    }

    private function number(mixed $value): ?float
    {
        return is_numeric($value) ? (float) $value : null;
    }
}
