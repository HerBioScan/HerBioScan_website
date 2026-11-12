<?php

namespace App\Services;

use App\Models\ExtractJobImage;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Intervention\Image\ImageManager;
use Intervention\Image\Drivers\Gd\Driver;
use RuntimeException;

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

    /**
     * Write the copy of a sheet that OCR and HerbaScan analyse: EXIF applied, turned clockwise by the
     * user's rotation, carrying no orientation tag. The original is left alone. Written once, because
     * rotation is locked after submission and HerbaScan's components are in this copy's frame.
     *
     * @return string|null the copy's stored path, or null when the original is already upright
     *
     * @throws RuntimeException when the copy is needed but cannot be made (format GD cannot decode, too large)
     */
    public function writeUprightCopy(ExtractJobImage $image): ?string
    {
        $rotation = $image->effectiveRotation();
        $exif = (int) $image->exif_orientation;

        if ($rotation === 0 && ($exif === 0 || $exif === 1)) {
            return null;
        }

        if (is_string($image->upright_path) && $image->upright_path !== '' && $this->exists($image->upright_path)) {
            return $image->upright_path;
        }

        $source = $this->absolutePath((string) $image->stored_path);
        $info = is_file($source) ? @getimagesize($source) : false;

        if ($info === false) {
            throw new RuntimeException('the file is missing or is not a readable image');
        }

        if (! in_array($info[2], [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP], true)) {
            throw new RuntimeException('only JPEG, PNG and WebP can be rotated');
        }

        // GD holds the decoded sheet and the rotated one at once (~10 bytes/pixel); running out of memory is
        // fatal and cannot be caught, so refuse before decoding.
        if ($info[0] * $info[1] * 10 > 1024 * 1024 * 1024) {
            throw new RuntimeException('the image is too large to rotate');
        }

        $previousLimit = ini_get('memory_limit');
        ini_set('memory_limit', '1024M');

        try {
            // read() applies EXIF orientation; GD's rotate() is counter-clockwise, hence the minus.
            $upright = (new ImageManager(new Driver()))->read($source);
            if ($rotation !== 0) {
                $upright->rotate(-$rotation);
            }

            $encoded = match ($info[2]) {
                IMAGETYPE_PNG => $upright->toPng(),
                IMAGETYPE_WEBP => $upright->toWebp(quality: 95),
                default => $upright->toJpeg(quality: 95),
            };

            $directory = trim(str_replace('\\', '/', dirname((string) $image->stored_path)), './');
            $uprightPath = ($directory !== '' ? $directory.'/' : '').'upright_'.basename((string) $image->stored_path);

            File::put($this->absolutePath($uprightPath), $encoded->toString());

            return $uprightPath;
        } catch (RuntimeException $e) {
            throw $e;
        } catch (\Throwable $e) {
            throw new RuntimeException('the image could not be rotated: '.$e->getMessage(), 0, $e);
        } finally {
            ini_set('memory_limit', $previousLimit);
        }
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