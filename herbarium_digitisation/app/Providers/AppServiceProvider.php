<?php

namespace App\Providers;

use App\Filesystem\PublicSigningS3Adapter;
use App\Models\ExtractJob;
use App\Policies\DigitisationJobPolicy;
use App\Services\ColourCorrectionService;
use App\Services\ColourCorrectionStateService;
use App\Services\DigitisationJobStateService;
use App\Services\ImageQualityCheckService;
use App\Services\ImageQualityCheckStateService;
use App\Services\HerbascanService;
use App\Services\OcrJobStateService;
use App\Services\OcrPipelineService;
use App\Services\ResultProcessingService;
use App\Services\UploadStorageService;
use Aws\S3\S3Client;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Date;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\ServiceProvider;
use Illuminate\Validation\Rules\Password;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        $this->app->singleton(UploadStorageService::class);

        // HerbaScan HTTP client — singleton, cheap to reuse
        $this->app->singleton(HerbascanService::class);

        // State service — stateless, singleton is safe
        $this->app->singleton(DigitisationJobStateService::class);

        // IQC HTTP client and state service
        $this->app->singleton(ImageQualityCheckService::class);
        $this->app->singleton(ImageQualityCheckStateService::class);

        // Colour correction HTTP client and state service
        $this->app->singleton(ColourCorrectionService::class);
        $this->app->singleton(ColourCorrectionStateService::class);

        // OCR HTTP client and callback state service
        $this->app->singleton(OcrPipelineService::class);
        $this->app->singleton(OcrJobStateService::class);

        // ResultProcessingService depends on HerbascanService
        $this->app->singleton(ResultProcessingService::class, function ($app) {
            return new ResultProcessingService($app->make(HerbascanService::class));
        });
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        $this->configureDefaults();
        $this->registerPolicies();
        $this->registerPublicSigningS3Driver();
    }

    /**
     * Same as the stock `s3` driver, but presigned URLs are signed for
     * `public_endpoint` (what browsers reach) instead of `endpoint` (what the
     * containers reach). See PublicSigningS3Adapter for why.
     */
    protected function registerPublicSigningS3Driver(): void
    {
        Storage::extend('s3-public-signing', function ($app, array $config) {
            $base = $app['filesystem']->createS3Driver($config);
            $s3Config = $base->getConfig();

            $signingClient = new S3Client(array_merge($s3Config, [
                'endpoint' => $config['public_endpoint'] ?? $s3Config['endpoint'] ?? null,
            ]));

            return new PublicSigningS3Adapter(
                $base->getDriver(), $base->getAdapter(), $s3Config, $base->getClient(), $signingClient,
            );
        });
    }

    /**
     * Configure default behaviors for production-ready applications.
     */
    protected function configureDefaults(): void
    {
        Date::use(CarbonImmutable::class);

        DB::prohibitDestructiveCommands(
            app()->isProduction(),
        );

        Password::defaults(fn (): ?Password => app()->isProduction()
            ? Password::min(12)
                ->mixedCase()
                ->letters()
                ->numbers()
                ->symbols()
                ->uncompromised()
            : null,
        );
    }

    protected function registerPolicies(): void
    {
        Gate::policy(ExtractJob::class, DigitisationJobPolicy::class);
    }
}
