<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** Botanical areas are for junior and senior botanists only; admins (and any other role) are turned away. */
class EnsureUserIsBotanist
{
    public function handle(Request $request, Closure $next): Response
    {
        if (! $request->user()?->isBotanist()) {
            // Admins land on their own dashboard; any other role (or none) gets a plain 403, never a redirect loop.
            abort_unless($request->user()?->role === 'admin' && ! $request->expectsJson(), 403, 'This area is for botanists only.');

            return redirect()->route('admin_dashboard');
        }

        return $next($request);
    }
}
