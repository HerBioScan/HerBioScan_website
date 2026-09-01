<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    /*
    |--------------------------------------------------------------------------
    | HerbaScan Microservice
    |--------------------------------------------------------------------------
    |
    | Connection settings for the HerbaScan digitisation microservice.
    | HERBASCAN_API_KEY is used when Laravel calls the microservice.
    | HERBASCAN_CALLBACK_TOKEN is the bearer token the microservice must include
    | when it calls back to Laravel's internal callback endpoint.
    |
    */
    'herbascan' => [
        'url'            => env('HERBASCAN_SERVICE_URL', 'http://127.0.0.1:9000'),
        'api_key'        => env('HERBASCAN_API_KEY'),
        'callback_token' => env('HERBASCAN_CALLBACK_TOKEN'),
    ],

    /*
    |--------------------------------------------------------------------------
    | Image Quality Check (IQC) Microservice
    |--------------------------------------------------------------------------
    |
    | Pre-flight quality checks for uploaded images. Laravel stores uploads,
    | dispatches IQC asynchronously, then accepts/rejects each image from the
    | callback payload before submitting accepted images downstream.
    |
    */
    'image_quality_check' => [
        'url'            => env('IQC_SERVICE_URL'),
        'api_key'        => env('IQC_API_KEY'),
        'callback_token' => env('IQC_CALLBACK_TOKEN'),
        'uploads_dir'    => env('DIGITISATION_UPLOADS_DIR', base_path('uploads')),
    ],

    /*
    |--------------------------------------------------------------------------
    | Colour Correction (CC) Microservice
    |--------------------------------------------------------------------------
    |
    | Corrects colour using a reference colour card, run on images already
    | accepted by IQC. Deliberately standalone: it does not import any IQC
    | classes, so the dispatch call in ImageQualityCheckStateService is the
    | only integration seam — if IQC is ever removed, that one call site
    | just moves to wherever images are next considered "ready".
    |
    */
    'colour_correction' => [
        'url'            => env('CC_SERVICE_URL'),
        'api_key'        => env('CC_API_KEY'),
        'callback_token' => env('CC_CALLBACK_TOKEN'),
    ],

    /*
    |--------------------------------------------------------------------------
    | OCR Pipeline Microservice
    |--------------------------------------------------------------------------
    |
    | OCR extraction pipeline used after IQC is accepted. Laravel submits the
    | accepted images and receives asynchronous callbacks with per-image
    | llm_verified fields.
    |
    */
    'ocr_pipeline' => [
        'url' => env('OCR_PIPELINE_URL', 'http://127.0.0.1:8002'),
        'callback_base_url' => env('OCR_CALLBACK_BASE_URL'),
        'callback_token' => env('OCR_CALLBACK_TOKEN'),
        'default_engine' => env('OCR_DEFAULT_ENGINE', 'tesseract'),
        'fallback_policy' => env('OCR_FALLBACK_POLICY', 'none'),
        'engines' => array_values(array_filter(array_map(
            static fn($engine) => strtolower(trim((string) $engine)),
            explode(',', (string) env('OCR_ALLOWED_ENGINES', 'tesseract,qwen'))
        ), static fn($engine) => $engine !== '')),
    ],

    /*
    |--------------------------------------------------------------------------
    | Identification Pipeline Microservice
    |--------------------------------------------------------------------------
    */
    'identification_pipeline' => [
        'url' => env('IDENTIFICATION_API_URL', 'http://127.0.0.1:8001'),
    ],

    /*
    |--------------------------------------------------------------------------
    | Digitisation Output Storage
    |--------------------------------------------------------------------------
    |
    | Durable storage for post-processed output artifacts copied from
    | HerbaScan after job completion.
    |
    */
    'digitisation_outputs' => [
        'disk' => env('DIGITISATION_OUTPUTS_DISK', env('FILESYSTEM_DISK', 'local')),
        'prefix' => env('DIGITISATION_OUTPUTS_PREFIX', 'digitisation/outputs'),
    ],

    /*
    |--------------------------------------------------------------------------
    | WFO Species Data Import
    |--------------------------------------------------------------------------
    |
    | Used by ProcessWfoImportJob to shell out to the genus-filtering script
    | before handing the filtered TSVs to the wfo:import artisan command.
    |
    */
    'wfo_import' => [
        'python_bin' => env('WFO_PYTHON_BIN', 'python'),
        'script_path' => env('WFO_FILTER_SCRIPT_PATH', base_path('../ai_service_identification/scripts/filter_wfo_by_genus.py')),
    ],

];
