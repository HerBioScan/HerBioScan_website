<?php

use App\Http\Middleware\VerifyCallbackToken;
use App\Http\Middleware\VerifyColourCorrectionCallbackToken;
use App\Http\Middleware\VerifyIqcCallbackToken;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

uses(Tests\TestCase::class);

describe('VerifyCallbackToken middleware', function () {
    it('passes request through to next handler', function () {
        config(['services.herbascan.callback_token' => 'herbascan-test-secret']);

        $middleware = new VerifyCallbackToken();
        $request    = Request::create('/api/callback', 'POST');
        $request->headers->set('Authorization', 'Bearer herbascan-test-secret');

        $called = false;
        $next = function ($req) use (&$called): Response {
            $called = true;
            return new Response('OK');
        };

        $response = $middleware->handle($request, $next);

        expect($called)->toBeTrue();
        expect($response->getContent())->toBe('OK');
    });

    it('returns 401 when no token provided', function () {
        config(['services.herbascan.callback_token' => 'herbascan-test-secret']);

        $middleware = new VerifyCallbackToken();
        $request    = Request::create('/api/callback', 'POST');

        $called = false;
        $next = function ($req) use (&$called): Response {
            $called = true;
            return new Response('OK');
        };

        $response = $middleware->handle($request, $next);

        expect($called)->toBeFalse();
        expect($response->getStatusCode())->toBe(401);
    });
});

describe('VerifyIqcCallbackToken middleware', function () {
    it('passes request through to next handler', function () {
        config(['services.image_quality_check.callback_token' => 'iqc-test-secret']);

        $middleware = new VerifyIqcCallbackToken();
        $request    = Request::create('/api/iqc/callback', 'POST');
        $request->headers->set('Authorization', 'Bearer iqc-test-secret');

        $called = false;
        $next = function ($req) use (&$called): Response {
            $called = true;
            return new Response('OK');
        };

        $response = $middleware->handle($request, $next);

        expect($called)->toBeTrue();
        expect($response->getContent())->toBe('OK');
    });

    it('returns 401 when no token provided', function () {
        config(['services.image_quality_check.callback_token' => 'iqc-test-secret']);

        $middleware = new VerifyIqcCallbackToken();
        $request    = Request::create('/api/iqc/callback', 'POST');

        $called = false;
        $next = function ($req) use (&$called): Response {
            $called = true;
            return new Response('OK');
        };

        $response = $middleware->handle($request, $next);

        expect($called)->toBeFalse();
        expect($response->getStatusCode())->toBe(401);
    });
});

describe('VerifyColourCorrectionCallbackToken middleware', function () {
    it('passes request through to next handler', function () {
        config(['services.colour_correction.callback_token' => 'cc-test-secret']);

        $middleware = new VerifyColourCorrectionCallbackToken();
        $request    = Request::create('/api/colour-correction/callback', 'POST');
        $request->headers->set('Authorization', 'Bearer cc-test-secret');

        $called = false;
        $next = function ($req) use (&$called): Response {
            $called = true;
            return new Response('OK');
        };

        $response = $middleware->handle($request, $next);

        expect($called)->toBeTrue();
        expect($response->getContent())->toBe('OK');
    });

    it('returns 401 when no token provided', function () {
        config(['services.colour_correction.callback_token' => 'cc-test-secret']);

        $middleware = new VerifyColourCorrectionCallbackToken();
        $request    = Request::create('/api/colour-correction/callback', 'POST');

        $called = false;
        $next = function ($req) use (&$called): Response {
            $called = true;
            return new Response('OK');
        };

        $response = $middleware->handle($request, $next);

        expect($called)->toBeFalse();
        expect($response->getStatusCode())->toBe(401);
    });

    it('returns 500 when callback token is not configured', function () {
        config(['services.colour_correction.callback_token' => null]);

        $middleware = new VerifyColourCorrectionCallbackToken();
        $request    = Request::create('/api/colour-correction/callback', 'POST');
        $request->headers->set('Authorization', 'Bearer anything');

        $response = $middleware->handle($request, fn($req) => new Response('OK'));

        expect($response->getStatusCode())->toBe(500);
    });
});
