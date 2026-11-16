<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

class EnsureUserIsActive
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        // A pending account (registered, not yet approved) may only see the holding page and sign out.
        if ($user?->status === 'pending') {
            if ($request->routeIs('pending', 'logout')) {
                return $next($request);
            }

            abort_if($request->expectsJson(), 403, 'Your account is awaiting administrator approval.');

            return redirect()->route('pending');
        }

        if ($user && $user->status === 'inactive') {
            Auth::guard('web')->logout();
            $request->session()->invalidate();
            $request->session()->regenerateToken();

            return redirect()->route('login')->withErrors([
                'email' => __('Your account has been deactivated. Please contact an administrator.'),
            ]);
        }

        return $next($request);
    }
}
