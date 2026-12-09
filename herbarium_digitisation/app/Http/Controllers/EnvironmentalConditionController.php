<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

class EnvironmentalConditionController extends Controller
{
    // Belt-and-suspenders only - the real invalidation is sdm:publish
    // deleting these files itself (see PublishSdmOutputs::publishEnvLookup).
    // This only matters if that delete never ran (publish crashed first) or
    // the files were restored by hand from an old backup.
    private const LOOKUP_MAX_AGE_SECONDS = 86400; // 24h

    /**
     * Labels/units for the 9 variables the lookup grid carries (the
     * survivors of 04_variable_selection.R's correlation filter) -- keeps
     * the raw R variable codes from being shown unexplained to the user.
     */
    private const VARIABLE_META = [
        'bio2' => ['label' => 'Mean Diurnal Temperature Range', 'unit' => '°C'],
        'bio4' => ['label' => 'Temperature Seasonality', 'unit' => ''],
        'bio10' => ['label' => 'Mean Temperature of Warmest Quarter', 'unit' => '°C'],
        'bio16' => ['label' => 'Precipitation of Wettest Quarter', 'unit' => 'mm'],
        'bio18' => ['label' => 'Precipitation of Warmest Quarter', 'unit' => 'mm'],
        'bio19' => ['label' => 'Precipitation of Coldest Quarter', 'unit' => 'mm'],
        'soc' => ['label' => 'Soil Organic Carbon', 'unit' => ''],
        'sand' => ['label' => 'Sand Content', 'unit' => ''],
        'nitrogen' => ['label' => 'Nitrogen Content', 'unit' => ''],
    ];

    /**
     * Previously shelled out to `Rscript R/query_env_point.R <lng> <lat>`
     * on every request -- replaced with a lookup against a precomputed
     * grid (scripts/export_env_lookup.py's output, published by
     * `sdm:publish`) for the same reason SuitabilityMapLayer.tsx's rasters
     * were downsampled offline rather than processed live: R/terra isn't
     * installed in the app's Docker image, sdm_pipeline isn't mounted into
     * it, and the live script's own source raster (data/env/
     * predictors_full.tif) isn't even distributed to most machines. See
     * scripts/export_env_lookup.py's docstring for the full reasoning.
     */
    public function show(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'lat' => 'required|numeric|between:-90,90',
            'lng' => 'required|numeric|between:-180,180',
        ]);

        $lookup = $this->cachedLookupFiles();
        if ($lookup === null) {
            return response()->json([
                'error' => __('Environmental data is not published yet (run scripts/export_env_lookup.py then sdm:publish in sdm_pipeline).'),
            ], 500);
        }

        [$binPath, $sidecar] = $lookup;

        $values = $this->readCell($binPath, $sidecar, (float) $validated['lat'], (float) $validated['lng']);
        if ($values === null) {
            return response()->json(['error' => __('No environmental data at this location (outside the study area).')], 422);
        }

        $variables = [];
        foreach ($values as $code => $value) {
            $meta = self::VARIABLE_META[$code] ?? ['label' => $code, 'unit' => ''];
            $variables[] = [
                'code' => $code,
                'label' => $meta['label'],
                'unit' => $meta['unit'],
                'value' => $value,
            ];
        }

        return response()->json(['variables' => $variables]);
    }

    /**
     * Reads the 9 band values for whichever grid cell (lat, lng) falls
     * into -- a single fseek()+fread() since export_env_lookup.py writes
     * the grid pixel-interleaved specifically so one cell's values are
     * contiguous. Returns null for a point outside the grid's bounds, or
     * where every band is nodata (e.g. open ocean) -- same two "no data
     * here" cases R/query_env_point.R's fail() used to cover.
     *
     * @return array<string, float>|null
     */
    private function readCell(string $binPath, array $sidecar, float $lat, float $lng): ?array
    {
        $width = $sidecar['width'];
        $height = $sidecar['height'];
        $bands = $sidecar['bands'];
        $transform = $sidecar['transform'];

        $col = (int) floor(($lng - $transform['origin_x']) / $transform['pixel_width']);
        $row = (int) floor(($lat - $transform['origin_y']) / $transform['pixel_height']);

        if ($col < 0 || $col >= $width || $row < 0 || $row >= $height) {
            return null;
        }

        $bandCount = count($bands);
        $byteOffset = ($row * $width + $col) * $bandCount * 4;

        $handle = fopen($binPath, 'rb');
        if ($handle === false) {
            return null;
        }
        fseek($handle, $byteOffset);
        $raw = fread($handle, $bandCount * 4);
        fclose($handle);

        if ($raw === false || strlen($raw) !== $bandCount * 4) {
            return null;
        }

        $floats = array_values(unpack('g*', $raw));

        $result = [];
        $allNaN = true;
        foreach ($bands as $i => $code) {
            $value = $floats[$i];
            if (! is_nan($value)) {
                $allNaN = false;
            }
            $result[$code] = $value;
        }

        if ($allNaN) {
            return null;
        }

        // NaN bands (partial nodata, e.g. soil data missing but climate
        // present) are dropped from the response rather than sent as NaN,
        // which isn't valid JSON.
        return array_filter($result, fn ($v) => ! is_nan($v));
    }

    /**
     * Downloads scripts/export_env_lookup.py's two output files from the
     * same SDM_OUTPUTS_DISK/SDM_OUTPUTS_PREFIX the suitability rasters use
     * and caches them on local disk (not a Cache::remember of their
     * contents -- readCell() needs real fseek() random access, which
     * means an actual file). sdm:publish deletes these two files whenever it
     * re-publishes the env lookup grid, so that's the real invalidation;
     * LOOKUP_MAX_AGE_SECONDS below is just a time-based fallback in case
     * that delete is ever missed.
     *
     * @return array{0: string, 1: array}|null [local .bin path, decoded sidecar JSON]
     */
    private function cachedLookupFiles(): ?array
    {
        $disk = env('SDM_OUTPUTS_DISK', 'local');
        $prefix = trim(env('SDM_OUTPUTS_PREFIX', 'sdm'), '/');

        $localDir = storage_path('app/sdm-env-lookup');
        $binLocal = "{$localDir}/predictors_lookup.bin";
        $jsonLocal = "{$localDir}/predictors_lookup.json";

        $stale = file_exists($binLocal) && file_exists($jsonLocal)
            && (time() - filemtime($binLocal)) > self::LOOKUP_MAX_AGE_SECONDS;

        if (! file_exists($binLocal) || ! file_exists($jsonLocal) || $stale) {
            $binRemote = "{$prefix}/env_lookup/predictors_lookup.bin";
            $jsonRemote = "{$prefix}/env_lookup/predictors_lookup.json";

            if (! Storage::disk($disk)->exists($binRemote) || ! Storage::disk($disk)->exists($jsonRemote)) {
                return null;
            }

            if (! is_dir($localDir)) {
                mkdir($localDir, 0755, true);
            }

            file_put_contents($binLocal, Storage::disk($disk)->get($binRemote));
            file_put_contents($jsonLocal, Storage::disk($disk)->get($jsonRemote));
        }

        $sidecar = json_decode((string) file_get_contents($jsonLocal), true);
        if (! is_array($sidecar)) {
            return null;
        }

        return [$binLocal, $sidecar];
    }
}
