<?php

namespace App\Http\Controllers;

use App\Models\IdentificationRequest;
use Illuminate\Support\Facades\Auth;


class PredictionDashboardController extends Controller
{
    public function index()
    {
        $jobs = IdentificationRequest::with('predictions')
            ->where(fn ($q) => $q->where('user_id', Auth::id())->orWhere('is_shared', true))
            ->orderBy('created_at', 'desc')
            ->get();

        return response()->json([
            'jobs' => $jobs
        ]);
    }
}
