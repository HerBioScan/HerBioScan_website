<?php

namespace App\Http\Controllers;

use App\Models\IdentificationRequest;


class PredictionDashboardController extends Controller
{
    public function index()
    {
        $jobs = IdentificationRequest::with('predictions')
            ->orderBy('created_at', 'desc')
            ->get();

        return response()->json([
            'jobs' => $jobs
        ]);
    }
}
