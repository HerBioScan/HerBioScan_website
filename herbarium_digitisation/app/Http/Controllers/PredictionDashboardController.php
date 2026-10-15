<?php

namespace App\Http\Controllers;

use App\Models\IdentificationRequest;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

class PredictionDashboardController extends Controller
{
    // Status → category twin of getJobCategory() in resources/js/pages/user/history.tsx — keep in sync.
    // Anything not listed here (pending, processing) counts as 'processing'.
    private const SUCCESSFUL_STATUSES = ['completed', 'corrected'];

    private const FAILED_STATUSES = ['failed'];

    public function index(Request $request): JsonResponse
    {
        $perPage = min(max((int) $request->integer('per_page', 9), 1), 200);
        $filter = (string) $request->query('filter', 'all');

        $visible = fn ($query) => $query->where(
            fn ($q) => $q->where('user_id', Auth::id())->orWhere('is_shared', true)
        );

        // Per-category totals for the filter pills, independent of filter and page.
        $counts = ['successful' => 0, 'processing' => 0, 'failed' => 0];
        IdentificationRequest::query()
            ->tap($visible)
            ->selectRaw('status, count(*) as total')
            ->groupBy('status')
            ->pluck('total', 'status')
            ->each(function ($total, $status) use (&$counts) {
                $category = in_array($status, self::SUCCESSFUL_STATUSES, true) ? 'successful'
                    : (in_array($status, self::FAILED_STATUSES, true) ? 'failed' : 'processing');
                $counts[$category] += (int) $total;
            });
        $counts['all'] = array_sum($counts);

        $jobs = IdentificationRequest::with('predictions')
            ->tap($visible)
            ->when($filter === 'successful', fn ($q) => $q->whereIn('status', self::SUCCESSFUL_STATUSES))
            ->when($filter === 'failed', fn ($q) => $q->whereIn('status', self::FAILED_STATUSES))
            ->when($filter === 'processing', fn ($q) => $q->whereNotIn('status', [...self::SUCCESSFUL_STATUSES, ...self::FAILED_STATUSES]))
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->paginate($perPage);

        return response()->json([
            'data' => $jobs->items(),
            'meta' => [
                'current_page' => $jobs->currentPage(),
                'last_page' => $jobs->lastPage(),
                'per_page' => $jobs->perPage(),
                'total' => $jobs->total(),
            ],
            'counts' => $counts,
        ]);
    }
}
