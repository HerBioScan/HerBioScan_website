<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Cache;

class PipelineSetting extends Model
{
    protected $fillable = [
        'iqc_enabled',
        'cc_enabled',
        'ocr_enabled',
        'herbascan_enabled',
        'pcd_retrain_threshold',
    ];

    protected $casts = [
        'iqc_enabled' => 'boolean',
        'cc_enabled' => 'boolean',
        'ocr_enabled' => 'boolean',
        'herbascan_enabled' => 'boolean',
        'pcd_retrain_threshold' => 'integer',
    ];

    private const CACHE_KEY = 'pipeline_settings';

    private const DEFAULTS = [
        'iqc_enabled' => true,
        'cc_enabled' => true,
        'ocr_enabled' => true,
        'herbascan_enabled' => true,
        'pcd_retrain_threshold' => 0,
    ];

    public static function current(): self
    {
        return Cache::rememberForever(
            self::CACHE_KEY,
            fn () => self::query()->first() ?? self::query()->create(self::DEFAULTS),
        );
    }

    public static function iqcEnabled(): bool
    {
        return self::current()->iqc_enabled;
    }

    public static function ccEnabled(): bool
    {
        return self::current()->cc_enabled;
    }

    public static function ocrEnabled(): bool
    {
        return self::current()->ocr_enabled;
    }

    public static function herbascanEnabled(): bool
    {
        return self::current()->herbascan_enabled;
    }

    public static function pcdRetrainThreshold(): int
    {
        return self::current()->pcd_retrain_threshold;
    }

    public static function updatePcdRetrainThreshold(int $threshold): self
    {
        $setting = self::query()->first() ?? self::query()->create(self::DEFAULTS);
        $setting->update(['pcd_retrain_threshold' => max(0, $threshold)]);

        Cache::forget(self::CACHE_KEY);

        return $setting;
    }

    public static function updateToggle(string $service, bool $enabled): self
    {
        $column = match ($service) {
            'iqc' => 'iqc_enabled',
            'cc' => 'cc_enabled',
            'ocr' => 'ocr_enabled',
            'herbascan' => 'herbascan_enabled',
            default => throw new \InvalidArgumentException("Unknown service: {$service}"),
        };

        $setting = self::query()->first() ?? self::query()->create(self::DEFAULTS);
        $setting->update([$column => $enabled]);

        Cache::forget(self::CACHE_KEY);

        return $setting;
    }
}
