<?php

namespace App\Services;

use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Intervention\Image\ImageManager;
use Intervention\Image\Drivers\Gd\Driver;

class UploadStorageService
{
    private const THUMBNAIL_WIDTH = 400;
    private const THUMBNAIL_PUBLIC_PREFIX = 'digitisation/thumbnails';
    private string $uploadsRoot;

    public function __construct()
    {
        $configuredPath = trim((string) config('services.image_quality_check.uploads_dir', ''));
        if ($configuredPath === '') {
            $configuredPath = base_path('uploads');
        }

        $this->uploadsRoot = $this->normalizeAbsolutePath($configuredPath);
    }

    public function rootPath(): string
    {
        return $this->uploadsRoot;
    }

    /**
     * Persist an uploaded file in uploads/{jobId}/ and return the stored relative path.
     *
     * @return array{stored_path:string,absolute_path:string,stored_filename:string}
     */
    public function storeUploadedFile(UploadedFile $file, string $jobId, ?string $runName = null): array
    {
        $directorySegment = $this->jobDirectorySegment($jobId, $runName);
        $jobDirectory = $this->jobDirectoryPath($directorySegment);
        File::ensureDirectoryExists($jobDirectory);

        $storedFilename = (string) Str::uuid() . '_' . $this->sanitizeOriginalFilename($file->getClientOriginalName());
        $file->move($jobDirectory, $storedFilename);

        $relativePath = $directorySegment . '/' . $storedFilename;
        $absolutePath = $this->absolutePath($relativePath);

        $thumbnailRelativePath = $this->generateThumbnail($absolutePath, $directorySegment, $storedFilename);

        return [
            'stored_path' => $relativePath,
            'absolute_path' => $absolutePath,
            'stored_filename' => $storedFilename,
            'thumbnail_path' => $thumbnailRelativePath,
        ];
    }

    public function absolutePath(string $storedPath): string
    {
        $normalized = str_replace('\\', '/', trim($storedPath));
        $normalized = ltrim($normalized, '/');

        // Backward compatibility for earlier rows that stored the "uploads/" prefix.
        if (str_starts_with($normalized, 'uploads/')) {
            $normalized = substr($normalized, strlen('uploads/'));
        }

        // Strip all '..' and '.' segments before path construction — kills taint
        // from any user-controlled value that reached stored_path.
        $segments = array_values(array_filter(
            explode('/', $normalized),
            fn(string $s) => $s !== '..' && $s !== '.' && $s !== ''
        ));
        $normalized = implode('/', $segments);

        $absolute = $this->normalizeAbsolutePath($this->uploadsRoot . '/' . $normalized);

        // Runtime containment check: realpath() resolves symlinks on existing files.
        $resolved = realpath($absolute);
        if ($resolved !== false) {
            $resolved = rtrim(str_replace('\\', '/', $resolved), '/');
            if (!str_starts_with($resolved . '/', $this->uploadsRoot . '/')) {
                throw new \RuntimeException("Path escapes upload root: {$storedPath}");
            }
            return $resolved;
        }

        return $absolute;
    }

    public function exists(string $storedPath): bool
    {
        return File::exists($this->absolutePath($storedPath));
    }

    private function jobDirectoryPath(string $directorySegment): string
    {
        return $this->normalizeAbsolutePath($this->uploadsRoot . '/' . trim($directorySegment));
    }

    private function jobDirectorySegment(string $jobId, ?string $runName): string
    {
        $baseName = Str::slug((string) $runName, '_');
        $baseName = $baseName !== '' ? Str::limit($baseName, 48, '') : 'run';

        return $baseName . '_' . trim($jobId);
    }

    private const THUMBNAIL_SUPPORTED_MIME = [
        'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/bmp',
    ];

    private function generateThumbnail(string $sourceAbsolutePath, string $directorySegment, string $storedFilename): ?string
    {
        $mime = @mime_content_type($sourceAbsolutePath);
        if ($mime === false || !in_array($mime, self::THUMBNAIL_SUPPORTED_MIME, true)) {
            return null;
        }

        // Not an upload limit: the original is stored regardless. Skip the thumbnail when GD
        // would need more than the 1024M memory limit (~5 bytes/pixel), as that is fatal and uncatchable.
        $dimensions = @getimagesize($sourceAbsolutePath);
        if ($dimensions !== false && $dimensions[0] * $dimensions[1] * 5 > 1024 * 1024 * 1024) {
            return null;
        }

        $previousLimit = ini_get('memory_limit');
        ini_set('memory_limit', '1024M');

        try {
            $thumbStoragePath = self::THUMBNAIL_PUBLIC_PREFIX . '/' . $directorySegment . '/' . $storedFilename;

            $encoded = (new ImageManager(new Driver()))
                ->read($sourceAbsolutePath)
                ->scaleDown(width: self::THUMBNAIL_WIDTH)
                ->toJpeg(quality: 85);

            $written = Storage::disk('s3')->put($thumbStoragePath, $encoded->toString());

            return $written ? $thumbStoragePath : null;
        } catch (\Throwable) {
            return null;
        } finally {
            ini_set('memory_limit', $previousLimit);
        }
    }

    public function sanitizeOriginalFilename(string $filename): string
    {
        $basename = basename($filename);
        $sanitized = preg_replace('/[^A-Za-z0-9._ -]/', '_', $basename) ?? $basename;
        $sanitized = str_replace(' ', '_', $sanitized);

        return $sanitized !== '' ? $sanitized : 'upload.bin';
    }

    private function normalizeAbsolutePath(string $path): string
    {
        $path = str_replace('\\', '/', $path);

        if (!preg_match('/^[A-Za-z]:\//', $path) && !str_starts_with($path, '/')) {
            $path = base_path($path);
        }

        return rtrim(str_replace('\\', '/', $path), '/');
    }
}