<?php

use App\Http\Middleware\HandleAppearance;
use App\Http\Middleware\HandleInertiaRequests;
use App\Http\Middleware\SetLocale;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Exceptions\PostTooLargeException;
use Illuminate\Http\Middleware\AddLinkHeadersForPreloadedAssets;
use Illuminate\Http\Request;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        channels: __DIR__.'/../routes/channels.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->encryptCookies(except: ['appearance', 'sidebar_state', 'locale']);

        // Opt-in: set TRUSTED_PROXIES=* (or a comma-separated IP list) when a TLS-terminating
        // proxy such as Tailscale Serve sits in front, so URLs and cookies follow its
        // X-Forwarded-Proto. Unset = nothing trusted, which is the default behaviour.
        if ($proxies = env('TRUSTED_PROXIES')) {
            $middleware->trustProxies(at: $proxies === '*' ? '*' : explode(',', $proxies));
        }

        if (env('APP_ENV') === 'local') {
            // Local setups can serve the UI under varying host/port combinations.
            // Keep IQC-triggering POST endpoints resilient to CSRF cookie drift in dev.
            $middleware->validateCsrfTokens(except: [
                'digitisation',
                'api/digitisation/jobs/*/submit',
                'api/digitisation/jobs/*/images/*/details',
                'api/digitisation/jobs/*/images/*/correction',
                'api/digitisation/jobs/*/images/*/herbarium-sheet',
            ]);
        }

        $middleware->web(append: [
            HandleAppearance::class,
            SetLocale::class,
            HandleInertiaRequests::class,
            AddLinkHeadersForPreloadedAssets::class,
            \App\Http\Middleware\EnsureUserIsActive::class,
        ]);

        $middleware->alias([
            'is_admin' => \App\Http\Middleware\EnsureUserIsAdmin::class,
            'botanist' => \App\Http\Middleware\EnsureUserIsBotanist::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->render(function (PostTooLargeException $e, Request $request) {
            if ($request->expectsJson()) {
                return response()->json([
                    'message' => 'Image exceeds the server upload limit. Start the app with `composer dev` (raises it), or raise upload_max_filesize and post_max_size in php.ini.',
                ], 413);
            }
        });
    })->create();
