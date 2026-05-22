<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\Response;

class VerifyIqcCallbackToken
{
    public function handle(Request $request, Closure $next): Response
    {
        $expected = config('services.image_quality_check.callback_token');

        if (empty($expected)) {
            Log::error('VerifyIqcCallbackToken: IQC_CALLBACK_TOKEN not set — rejecting request.', [
                'ip' => $request->ip(),
            ]);

            return response()->json(['message' => 'Service misconfigured.'], Response::HTTP_INTERNAL_SERVER_ERROR);
        }

        $provided = $request->bearerToken();

        if (empty($provided) || !hash_equals($expected, $provided)) {
            Log::warning('VerifyIqcCallbackToken: invalid or missing token.', [
                'ip' => $request->ip(),
            ]);

            return response()->json(['message' => 'Unauthorized.'], Response::HTTP_UNAUTHORIZED);
        }

        return $next($request);
    }
}
