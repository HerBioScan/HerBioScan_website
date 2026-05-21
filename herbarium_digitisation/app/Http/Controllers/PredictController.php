<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use App\Models\Inferences;
use App\Models\User;
use Illuminate\Support\Facades\Storage;
use App\Jobs\RunIdentificationJob;
use App\Models\JobStatus;
use App\Models\IdentificationRequest;
use App\Jobs\ProcessIdentificationJob;


class PredictController extends Controller
{

    public function identify(Request $request)
    {
        $path = $request->file('file')->store('identifications', 'public');

        $identification = IdentificationRequest::create([
            'image_path' => $path,
            'status' => 'pending'
        ]);

        ProcessIdentificationJob::dispatch($identification->id)
            ->onConnection('identification_database')
            ->onQueue('identification');

        return response()->json([
            'request_id' => $identification->id
        ]);
    }
    public function status($id)
    {
        $request = IdentificationRequest::with('predictions')
            ->findOrFail($id);

        return response()->json([
            ...$request->toArray(),
            'heatmap_url' => $request->heatmap_path
                ? asset('storage/' . $request->heatmap_path)
                : null,
        ]);
    }
}
