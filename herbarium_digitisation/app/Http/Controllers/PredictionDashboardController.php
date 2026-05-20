<?php

namespace App\Http\Controllers;

use App\Models\Inferences;
use App\Models\JobStatus;

class PredictionDashboardController extends Controller
{
    public function index()
    {
        return response()->json([
            "jobs" => JobStatus::orderBy('created_at', 'desc')->get(),
            "history" => Inferences::orderBy('created_at', 'desc')->get(),
        ]);
    }
}