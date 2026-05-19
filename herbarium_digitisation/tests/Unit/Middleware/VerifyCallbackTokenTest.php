<?php

use App\Http\Middleware\VerifyCallbackToken;
use App\Http\Middleware\VerifyIqcCallbackToken;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\Response;

uses(Tests\TestCase::class);

describe('VerifyCallbackToken middleware', function () {
    it('passes request through to next handler', function () {
        Log::shouldReceive('debug')->once();

        $middleware = new VerifyCallbackToken();
        $request    = Request::create('/api/callback', 'POST');

        $called = false;
        $next = function ($req) use (&$called): Response {
            $called = true;
            return new Response('OK');
        };

        $response = $middleware->handle($request, $next);

        expect($called)->toBeTrue();
        expect($response->getContent())->toBe('OK');
    });
});

describe('VerifyIqcCallbackToken middleware', function () {
    it('passes request through to next handler', function () {
        Log::shouldReceive('debug')->once();

        $middleware = new VerifyIqcCallbackToken();
        $request    = Request::create('/api/iqc/callback', 'POST');

        $called = false;
        $next = function ($req) use (&$called): Response {
            $called = true;
            return new Response('OK');
        };

        $response = $middleware->handle($request, $next);

        expect($called)->toBeTrue();
        expect($response->getContent())->toBe('OK');
    });
});
