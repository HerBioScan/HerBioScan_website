<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Facades\DB;

class PcdImage extends Model
{
    use HasFactory;

    protected $table = 'pcd_images';

    protected $primaryKey = 'image_id';

    protected $fillable = [
        'original_filename',
        'upload_folder',
        'storage_path',
        'display_path',
        'thumbnail_path',
        'width',
        'height',
        'split',
        'uploaded_by',
        'source',
        'source_extract_job_image_id',
        'verified_at',
        'verified_by',
    ];

    protected $casts = [
        'verified_at' => 'datetime',
    ];

    /** @var array<string, float> */
    private const SPLIT_RATIOS = ['train' => 0.8, 'val' => 0.1, 'test' => 0.1];

    public function annotations(): HasMany
    {
        return $this->hasMany(PcdAnnotation::class, 'pcd_image_id', 'image_id');
    }

    public function uploader(): BelongsTo
    {
        return $this->belongsTo(User::class, 'uploaded_by', 'user_id');
    }

    public function sourceExtractJobImage(): BelongsTo
    {
        return $this->belongsTo(ExtractJobImage::class, 'source_extract_job_image_id', 'image_id');
    }

    /**
     * Decide the split for a new image being uploaded right now, so the
     * dataset converges on 80/10/10 one upload at a time instead of needing
     * a manual batch pass. Picks whichever split is furthest below the
     * apportioned target for (current total + 1) — the same largest-
     * remainder apportionment autoSplitPending() uses for a batch, just
     * applied to a single new row.
     */
    public static function nextSplit(): string
    {
        $existingCounts = self::splitCounts();

        $targets = self::apportion(array_sum($existingCounts) + 1, self::SPLIT_RATIOS);

        $bestSplit = 'train';
        $bestGap = -INF;
        foreach (self::SPLIT_RATIOS as $split => $ratio) {
            $gap = $targets[$split] - $existingCounts[$split];
            if ($gap > $bestGap) {
                $bestGap = $gap;
                $bestSplit = $split;
            }
        }

        return $bestSplit;
    }

    /**
     * Backfills every currently-unassigned image (e.g. rows created before
     * splits were assigned at upload time) — tops up whichever split is
     * furthest below its 80/10/10 share of the *combined* (existing +
     * newly-assigned) total. Already-assigned images are never touched.
     *
     * @return array{assigned: int, train: int, val: int, test: int}
     */
    public static function autoSplitPending(): array
    {
        $unassigned = self::whereNull('split')->get();

        if ($unassigned->isEmpty()) {
            return ['assigned' => 0, 'train' => 0, 'val' => 0, 'test' => 0];
        }

        $existingCounts = self::splitCounts();
        $combinedTotal = array_sum($existingCounts) + $unassigned->count();
        $targets = self::apportion($combinedTotal, self::SPLIT_RATIOS);

        $needed = [];
        foreach (self::SPLIT_RATIOS as $split => $ratio) {
            $needed[$split] = max(0, $targets[$split] - $existingCounts[$split]);
        }

        // Existing assignments can already exceed their target share (e.g. a
        // prior batch skewed heavily toward one split) — in that case
        // $needed undershoots the actual unassigned count. Top up the gap
        // using the same ratio over just the unassigned images, so nothing
        // is left unassigned.
        $shortfall = $unassigned->count() - array_sum($needed);
        if ($shortfall > 0) {
            $topUp = self::apportion($shortfall, self::SPLIT_RATIOS);
            foreach (self::SPLIT_RATIOS as $split => $ratio) {
                $needed[$split] += $topUp[$split];
            }
        }

        $shuffled = $unassigned->shuffle()->values();
        $cursor = 0;
        $idsBySplit = ['train' => [], 'val' => [], 'test' => []];

        foreach (array_keys(self::SPLIT_RATIOS) as $split) {
            $count = min($needed[$split], $shuffled->count() - $cursor);
            for ($i = 0; $i < $count; $i++) {
                $idsBySplit[$split][] = $shuffled[$cursor]->image_id;
                $cursor++;
            }
        }

        DB::transaction(function () use ($idsBySplit) {
            foreach ($idsBySplit as $split => $ids) {
                if ($ids !== []) {
                    self::whereIn('image_id', $ids)->update(['split' => $split]);
                }
            }
        });

        return [
            'assigned' => $cursor,
            'train' => count($idsBySplit['train']),
            'val' => count($idsBySplit['val']),
            'test' => count($idsBySplit['test']),
        ];
    }

    /**
     * @return array{train: int, val: int, test: int}
     */
    private static function splitCounts(): array
    {
        return [
            'train' => self::where('split', 'train')->count(),
            'val' => self::where('split', 'val')->count(),
            'test' => self::where('split', 'test')->count(),
        ];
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
    private static function apportion(int $total, array $ratios): array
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
}
