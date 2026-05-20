<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use App\Models\Inferences;
use App\Models\User;
use Illuminate\Support\Facades\Storage;
use App\Jobs\RunIdentificationJob;
use App\Models\JobStatus;


class PredictController extends Controller
{

    // public function identify(Request $request)
    // {
    //     $baseUrl = config('services.identification_pipeline.url');
    //     if (!$request->hasFile('file')) {
    //         return response()->json(['error' => 'No file uploaded'], 400);
    //     }

    //     $file = $request->file('file');
    //     // Save the file to storage/app/public/identification_uploads
    //     $path=$file->store('identification_uploads','public');
    //     //get the URL for the forntend
    //     $fileURL =Storage::url($path);

    //     // Send file to FastAPI
    //     $response = Http::attach(
    //         'file',
    //         file_get_contents($file->getRealPath()),
    //         $file->getClientOriginalName()
    //     )->post($baseUrl .'/predict');

    //     if (!$response->successful()) {
    //         return response()->json(['error' => 'AI service failed'], 500);
    //     }

    //     $aiResults = $response->json();

    //     // Transform for frontend
    //     $formatted = collect($aiResults)->map(function ($item) {
    //         return [
    //             'name' => $item['species'],
    //             'score' => round($item['confidence'] * 100, 2),
    //             'classid' =>$item['class_index'] #for sample images, just solely the number 
    //         ];
    //     });

    //     return response()->json([
    //         'predictions' => $formatted,
    //         'save_path'=>$fileURL
    //     ]);
    // }
    public function identify(Request $request)
    {
        try {

            if (!$request->hasFile('file')) {
                return response()->json([
                    'error' => 'No file uploaded'
                ], 400);
            }

            $file = $request->file('file');

            // save into storage/app/public/identification_uploads
            $path = $file->store('identification_uploads', 'public');

            $job = JobStatus::create([
                'status' => 'pending',
                'file_path' => $path,
            ]);

            RunIdentificationJob::dispatch($job->id);

            return response()->json([
                'job_id' => $job->id,
                'status' => 'queued'
            ]);
        } catch (\Exception $e) {

            return response()->json([
                'error' => $e->getMessage()
            ], 500);
        }
    }
    public function getJobStatus($id)
    {
        $job = JobStatus::find($id);

        if (!$job) {
            return response()->json([
                'message' => 'Job not found'
            ], 404);
        }

        return response()->json([
            'id' => $job->id,
            'status' => $job->status,
            'result' => $job->result,
            'error' => $job->error
        ]);
    }

    // public function heatmap(Request $request)
    // {
    //     $baseUrl = config('services.identification_pipeline.url');
    //     if (!$request->hasFile('file')) {
    //         return response()->json(['error' => 'No file uploaded'], 400);
    //     }

    //     $file = $request->file('file');

    //     $response = Http::attach(
    //         'file',
    //         file_get_contents($file->getRealPath()),
    //         $file->getClientOriginalName()
    //     )->post($baseUrl .'/heatmap');

    //     if (!$response->successful()) {
    //         return response()->json(['error' => 'Heatmap generation failed'], 500);
    //     }

    //     return response()->json([
    //         'heatmap' => $response->json()['heatmap']
    //     ]);
    // }

    // public function store(Request $request)
    // {
    //     $request->validate([
    //         'predicted_label' => 'required|string',
    //         'confidence_score' => 'required|numeric',
    //         'inference_image_path' => 'required|string'
    //     ]);

    //     $inference = Inferences::create([
    //         'predicted_label' => $request->predicted_label,
    //         'confidence_score' => $request->confidence_score,
    //         'inference_image_path' =>$request->inference_image_path,

    //     ]);

    //     return response()->json([
    //         'message' => 'Inference saved',
    //         'data' => $inference
    //     ]);
    // }

    public function history()
    {
        // Retrieve inferences, perhaps ordering by newest first
        $history = Inferences::orderBy('created_at', 'desc')->get();

        return response()->json($history);
    }
}
