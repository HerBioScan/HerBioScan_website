<?php

namespace App\Http\Controllers;

use App\Models\ExtractJob;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ImageCorrectionController extends Controller
{
    public function update(string $externalJobId, int $imageId, Request $request): JsonResponse
    {
        $validated = $request->validate([
            'rotation'          => ['sometimes', 'nullable', 'integer', 'in:0,90,180,270'],
            'override_decision' => ['sometimes', 'nullable', 'string', 'in:accept'],
        ]);

        $job = ExtractJob::where('external_job_id', $externalJobId)->first();

        if (!$job) {
            return response()->json(['message' => __('Digitisation job not found.')], 404);
        }

        $image = $job->images()->where('image_id', $imageId)->first();

        if (!$image) {
            return response()->json(['message' => __('Image not found for this job.')], 404);
        }

        $updates = [];

        if (array_key_exists('rotation', $validated)) {
            $updates['manual_rotation'] = is_int($validated['rotation']) ? $validated['rotation'] : null;
        }

        if (array_key_exists('override_decision', $validated)) {
            $updates['user_override_decision'] = $validated['override_decision'];
        }

        if ($updates !== []) {
            $image->update($updates);
        }

        return response()->json([
            'image_id'               => $image->image_id,
            'manual_rotation'        => $image->manual_rotation,
            'user_override_decision' => $image->user_override_decision,
            'effective_rotation'     => $image->effectiveRotation(),
            'effectively_accepted'   => $image->effectivelyAccepted(),
        ]);
    }
}
