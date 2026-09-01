<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Process;

class EnvironmentalConditionController extends Controller
{
    /**
     * Labels/units for the 9 variables predictors_selected.tif actually carries
     * (the survivors of 04_variable_selection.R's correlation filter) -- keeps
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

    public function show(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'lat' => 'required|numeric|between:-90,90',
            'lng' => 'required|numeric|between:-180,180',
        ]);

        $root = $this->resolvePipelineRoot();
        if ($root === null) {
            return response()->json([
                'error' => 'sdm_pipeline is not available on this machine (SDM_PIPELINE_ROOT does not point to an existing directory).',
            ], 500);
        }

        if (! file_exists($root.'/R/query_env_point.R')) {
            return response()->json(['error' => 'query_env_point.R not found in sdm_pipeline.'], 500);
        }

        $rscript = env('RSCRIPT_PATH', 'Rscript');

        // R_LIBS_USER is only set when the web server process doesn't inherit
        // the same environment as an interactive terminal (see .env.example)
        // -- without it, R can silently fail to find packages like terra
        // that are actually installed and work fine from a normal shell.
        $env = [];
        if ($libs = env('R_LIBS_USER')) {
            $env['R_LIBS_USER'] = $libs;
        }

        $result = Process::path($root)
            ->timeout(30)
            ->env($env)
            ->run([$rscript, 'R/query_env_point.R', (string) $validated['lng'], (string) $validated['lat']]);

        if (! $result->successful()) {
            return response()->json(['error' => 'Failed to read environmental data.'], 500);
        }

        $data = json_decode($result->output(), true);
        if (! is_array($data)) {
            return response()->json(['error' => 'Environmental data script returned an unreadable response.'], 500);
        }
        if (isset($data['error'])) {
            return response()->json(['error' => $data['error']], 422);
        }

        $variables = [];
        foreach ($data as $code => $value) {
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
     * Mirrors PublishSdmOutputs::resolveOutputsPath()'s path-resolution
     * convention, pointed at the sdm_pipeline directory itself rather than
     * just outputs/.
     */
    private function resolvePipelineRoot(): ?string
    {
        $configured = env('SDM_PIPELINE_ROOT', '../sdm_pipeline');
        $resolved = str_starts_with($configured, '/') || preg_match('/^[A-Za-z]:[\\\\\/]/', $configured)
            ? $configured
            : base_path($configured);

        $real = realpath($resolved);

        return ($real !== false && is_dir($real)) ? $real : null;
    }
}
