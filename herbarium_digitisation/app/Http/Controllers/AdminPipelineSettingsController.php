<?php

namespace App\Http\Controllers;

use App\Models\PipelineSetting;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class AdminPipelineSettingsController extends Controller
{
    public function index(): Response
    {
        $settings = PipelineSetting::current();

        return Inertia::render('admin/pipeline_settings', [
            'iqcEnabled' => $settings->iqc_enabled,
            'ccEnabled'  => $settings->cc_enabled,
            'ocrEnabled' => $settings->ocr_enabled,
            'herbascanEnabled' => $settings->herbascan_enabled,
            'pcdRetrainThreshold' => $settings->pcd_retrain_threshold,
        ]);
    }

    public function update(Request $request): RedirectResponse
    {
        $validated = $request->validate([
            'service' => ['required', 'in:iqc,cc,ocr,herbascan'],
            'enabled' => ['required', 'boolean'],
        ]);

        PipelineSetting::updateToggle($validated['service'], $validated['enabled']);

        return back();
    }

    public function updatePcdRetrainThreshold(Request $request): RedirectResponse
    {
        $validated = $request->validate([
            'threshold' => ['required', 'integer', 'min:0'],
        ]);

        PipelineSetting::updatePcdRetrainThreshold($validated['threshold']);

        return back();
    }
}
