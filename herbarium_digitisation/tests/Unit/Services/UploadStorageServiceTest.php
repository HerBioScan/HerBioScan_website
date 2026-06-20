<?php

use App\Services\UploadStorageService;
use Illuminate\Support\Facades\Config;

uses(Tests\TestCase::class);

describe('UploadStorageService::absolutePath', function () {
    it('resolves relative path under uploads root', function () {
        $tmpDir = sys_get_temp_dir() . '/uss_test_' . uniqid();
        mkdir($tmpDir, 0777, true);
        Config::set('services.image_quality_check.uploads_dir', $tmpDir);

        $svc = new UploadStorageService();
        $abs = $svc->absolutePath('job123/image.jpg');

        expect($abs)->toContain('job123');
        expect($abs)->toContain('image.jpg');

        rmdir($tmpDir);
    });

    it('strips leading uploads/ prefix for backward compat', function () {
        $tmpDir = sys_get_temp_dir() . '/uss_test_' . uniqid();
        mkdir($tmpDir, 0777, true);
        Config::set('services.image_quality_check.uploads_dir', $tmpDir);

        $svc = new UploadStorageService();
        $withPrefix    = $svc->absolutePath('uploads/job123/image.jpg');
        $withoutPrefix = $svc->absolutePath('job123/image.jpg');

        expect($withPrefix)->toBe($withoutPrefix);

        rmdir($tmpDir);
    });
});

describe('UploadStorageService::exists', function () {
    it('returns true when file exists', function () {
        $tmpDir = sys_get_temp_dir() . '/uss_test_' . uniqid();
        mkdir($tmpDir, 0777, true);
        $tmpFile = $tmpDir . '/image.jpg';
        file_put_contents($tmpFile, 'data');
        Config::set('services.image_quality_check.uploads_dir', $tmpDir);

        $svc = new UploadStorageService();
        expect($svc->exists('image.jpg'))->toBeTrue();

        unlink($tmpFile);
        rmdir($tmpDir);
    });

    it('returns false when file does not exist', function () {
        $tmpDir = sys_get_temp_dir() . '/uss_test_' . uniqid();
        mkdir($tmpDir, 0777, true);
        Config::set('services.image_quality_check.uploads_dir', $tmpDir);

        $svc = new UploadStorageService();
        expect($svc->exists('no_such_file.jpg'))->toBeFalse();

        rmdir($tmpDir);
    });
});

describe('UploadStorageService::rootPath', function () {
    it('returns configured uploads root', function () {
        $tmpDir = sys_get_temp_dir() . '/uss_test_' . uniqid();
        mkdir($tmpDir, 0777, true);
        Config::set('services.image_quality_check.uploads_dir', $tmpDir);

        $svc = new UploadStorageService();
        expect($svc->rootPath())->toContain(str_replace('\\', '/', $tmpDir));

        rmdir($tmpDir);
    });
});
