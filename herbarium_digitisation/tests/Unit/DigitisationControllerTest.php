<?php

use App\Http\Controllers\DigitisationController;
use App\Services\DigitisationIngestionService;
use App\Services\DigitisationJobStateService;
use App\Services\HerbariumSheetIngestionService;
use App\Services\HerbascanService;
use App\Services\OcrPipelineService;
use App\Services\UploadStorageService;
use Illuminate\Support\Facades\Config;

uses(Tests\TestCase::class);

afterEach(fn() => Mockery::close());

function makeDigitisationController(): DigitisationController
{
    return new DigitisationController(
        Mockery::mock(UploadStorageService::class),
        Mockery::mock(HerbascanService::class),
        Mockery::mock(OcrPipelineService::class),
        Mockery::mock(DigitisationJobStateService::class),
        Mockery::mock(DigitisationIngestionService::class),
        Mockery::mock(HerbariumSheetIngestionService::class),
    );
}

function callDigitisation(string $method, mixed ...$args): mixed
{
    $ctrl = makeDigitisationController();
    $ref = new ReflectionMethod($ctrl, $method);
    $ref->setAccessible(true);
    return $ref->invoke($ctrl, ...$args);
}

// ─── normalizeScalarString ────────────────────────────────────────────────────

describe('normalizeScalarString', function () {
    it('returns empty string for null', function () {
        expect(callDigitisation('normalizeScalarString', null))->toBe('');
    });

    it('trims whitespace from strings', function () {
        expect(callDigitisation('normalizeScalarString', '  Rosa  '))->toBe('Rosa');
    });

    it('converts integer to string', function () {
        expect(callDigitisation('normalizeScalarString', 42))->toBe('42');
    });

    it('converts float to string', function () {
        expect(callDigitisation('normalizeScalarString', 3.14))->toBe('3.14');
    });

    it('converts bool true to "1"', function () {
        expect(callDigitisation('normalizeScalarString', true))->toBe('1');
    });

    it('converts bool false to empty string', function () {
        expect(callDigitisation('normalizeScalarString', false))->toBe('');
    });

    it('returns first scalar from array', function () {
        expect(callDigitisation('normalizeScalarString', ['Rosa', 'Ficus']))->toBe('Rosa');
    });

    it('skips non-scalar array items to reach first scalar', function () {
        expect(callDigitisation('normalizeScalarString', [['nested'], 'Rosa']))->toBe('Rosa');
    });

    it('returns empty string for array with no scalar items', function () {
        expect(callDigitisation('normalizeScalarString', [['a'], ['b']]))->toBe('');
    });

    it('returns empty string for empty array', function () {
        expect(callDigitisation('normalizeScalarString', []))->toBe('');
    });
});

// ─── resolveFieldValue ────────────────────────────────────────────────────────

describe('resolveFieldValue', function () {
    it('returns original when correct is true', function () {
        $payload = ['correct' => true, 'original' => 'Rosa', 'suggestion' => 'Rosaceae'];
        expect(callDigitisation('resolveFieldValue', $payload))->toBe('Rosa');
    });

    it('returns suggestion when correct is false and suggestion present', function () {
        $payload = ['correct' => false, 'original' => 'Roosa', 'suggestion' => 'Rosa'];
        expect(callDigitisation('resolveFieldValue', $payload))->toBe('Rosa');
    });

    it('falls back to original when correct is false and suggestion is empty', function () {
        $payload = ['correct' => false, 'original' => 'Rosa', 'suggestion' => ''];
        expect(callDigitisation('resolveFieldValue', $payload))->toBe('Rosa');
    });

    it('prefers suggestion when correct is null', function () {
        $payload = ['correct' => null, 'original' => 'Roosa', 'suggestion' => 'Rosa'];
        expect(callDigitisation('resolveFieldValue', $payload))->toBe('Rosa');
    });

    it('falls back to original when correct is null and suggestion is empty', function () {
        $payload = ['correct' => null, 'original' => 'Rosa', 'suggestion' => ''];
        expect(callDigitisation('resolveFieldValue', $payload))->toBe('Rosa');
    });

    it('prefers suggestion when correct key is missing', function () {
        $payload = ['original' => 'Roosa', 'suggestion' => 'Rosa'];
        expect(callDigitisation('resolveFieldValue', $payload))->toBe('Rosa');
    });

    it('returns empty string when both original and suggestion are absent', function () {
        expect(callDigitisation('resolveFieldValue', []))->toBe('');
    });
});

// ─── normalizeEditableDetails ─────────────────────────────────────────────────

describe('normalizeEditableDetails', function () {
    it('trims keys and normalizes values', function () {
        $result = callDigitisation('normalizeEditableDetails', [' genus ' => ' Rosa ']);
        expect($result)->toBe(['genus' => 'Rosa']);
    });

    it('skips integer keys', function () {
        $result = callDigitisation('normalizeEditableDetails', [0 => 'value']);
        expect($result)->toBe([]);
    });

    it('skips empty and whitespace-only keys', function () {
        $result = callDigitisation('normalizeEditableDetails', ['' => 'a', '   ' => 'b']);
        expect($result)->toBe([]);
    });

    it('converts null values to empty string', function () {
        $result = callDigitisation('normalizeEditableDetails', ['genus' => null]);
        expect($result)->toBe(['genus' => '']);
    });

    it('returns empty array for empty input', function () {
        expect(callDigitisation('normalizeEditableDetails', []))->toBe([]);
    });
});

// ─── extractEditableDetails ───────────────────────────────────────────────────

describe('extractEditableDetails', function () {
    it('uses edited_details when present', function () {
        $input = ['edited_details' => ['genus' => 'Rosa']];
        expect(callDigitisation('extractEditableDetails', $input))->toBe(['genus' => 'Rosa']);
    });

    it('resolves field_validation when no edited_details key', function () {
        $input = [
            'field_validation' => [
                'genus' => ['correct' => true, 'original' => 'Rosa', 'suggestion' => 'Roosa'],
            ],
        ];
        expect(callDigitisation('extractEditableDetails', $input))->toBe(['genus' => 'Rosa']);
    });

    it('skips non-string field keys in field_validation and falls back to flat map', function () {
        // All field_validation keys are integers → $resolved stays empty → flat-map fallback runs.
        // Flat map processes $llmVerified itself, so field_validation key appears in output.
        $input = ['field_validation' => [0 => ['correct' => true, 'original' => 'Rosa']]];
        $result = callDigitisation('extractEditableDetails', $input);
        expect($result)->toHaveKey('field_validation');
        expect(array_key_exists(0, $result))->toBeFalse();
    });

    it('skips non-array payloads in field_validation and falls back to flat map', function () {
        // 'genus' is valid string key but payload is not array → skipped → resolved stays empty.
        // Flat-map fallback runs on $llmVerified, returning field_validation as a normalized string.
        $input = ['field_validation' => ['genus' => 'not-an-array']];
        $result = callDigitisation('extractEditableDetails', $input);
        expect($result)->toHaveKey('field_validation');
        expect($result)->not->toHaveKey('genus');
    });

    it('falls back to flat scalar map when neither edited_details nor field_validation present', function () {
        $input = ['genus' => 'Rosa', 'collector' => 'John'];
        expect(callDigitisation('extractEditableDetails', $input))->toBe(['genus' => 'Rosa', 'collector' => 'John']);
    });

    it('excludes null values in flat fallback', function () {
        // null is not scalar (is_scalar returns false) and not array
        $input = ['genus' => 'Rosa', 'notes' => null];
        $result = callDigitisation('extractEditableDetails', $input);
        expect($result)->toHaveKey('genus')->not->toHaveKey('notes');
    });

    it('returns empty array for empty input', function () {
        expect(callDigitisation('extractEditableDetails', []))->toBe([]);
    });
});

// ─── resolveMeasurementSourceFilename ─────────────────────────────────────────

describe('resolveMeasurementSourceFilename', function () {
    it('returns basename from filename key', function () {
        $result = callDigitisation('resolveMeasurementSourceFilename', ['filename' => '/path/to/image.jpg']);
        expect($result)->toBe('image.jpg');
    });

    it('returns basename from image_filename key when filename absent', function () {
        $result = callDigitisation('resolveMeasurementSourceFilename', ['image_filename' => 'photo.png']);
        expect($result)->toBe('photo.png');
    });

    it('normalises backslash paths', function () {
        $result = callDigitisation('resolveMeasurementSourceFilename', ['filename' => 'C:\\images\\specimen.jpg']);
        expect($result)->toBe('specimen.jpg');
    });

    it('prefers filename over image_filename (candidate key order)', function () {
        $result = callDigitisation('resolveMeasurementSourceFilename', [
            'image_filename' => 'second.jpg',
            'filename'       => 'first.jpg',
        ]);
        expect($result)->toBe('first.jpg');
    });

    it('skips empty string values and moves to next candidate', function () {
        $result = callDigitisation('resolveMeasurementSourceFilename', [
            'filename'       => '',
            'image_filename' => 'photo.jpg',
        ]);
        expect($result)->toBe('photo.jpg');
    });

    it('returns null when no candidate key matches', function () {
        expect(callDigitisation('resolveMeasurementSourceFilename', ['unrelated' => 'value']))->toBeNull();
    });

    it('returns null for empty record', function () {
        expect(callDigitisation('resolveMeasurementSourceFilename', []))->toBeNull();
    });
});

// ─── allowedOcrEngines ────────────────────────────────────────────────────────

describe('allowedOcrEngines', function () {
    it('lowercases and trims engines from array config', function () {
        Config::set('services.ocr_pipeline.engines', ['Tesseract', ' QWEN ']);
        expect(callDigitisation('allowedOcrEngines'))->toBe(['tesseract', 'qwen']);
    });

    it('splits comma-separated string config', function () {
        Config::set('services.ocr_pipeline.engines', 'tesseract,qwen');
        expect(callDigitisation('allowedOcrEngines'))->toBe(['tesseract', 'qwen']);
    });

    it('deduplicates engines', function () {
        Config::set('services.ocr_pipeline.engines', ['tesseract', 'tesseract', 'qwen']);
        expect(callDigitisation('allowedOcrEngines'))->toBe(['tesseract', 'qwen']);
    });

    it('falls back to tesseract when config produces empty list', function () {
        Config::set('services.ocr_pipeline.engines', []);
        expect(callDigitisation('allowedOcrEngines'))->toBe(['tesseract']);
    });

    it('filters blank entries from array', function () {
        Config::set('services.ocr_pipeline.engines', ['tesseract', '', '  ']);
        expect(callDigitisation('allowedOcrEngines'))->toBe(['tesseract']);
    });
});

// ─── defaultOcrEngine ────────────────────────────────────────────────────────

describe('defaultOcrEngine', function () {
    it('returns configured default when it is in allowed list', function () {
        Config::set('services.ocr_pipeline.engines', ['tesseract', 'qwen']);
        Config::set('services.ocr_pipeline.default_engine', 'qwen');
        expect(callDigitisation('defaultOcrEngine'))->toBe('qwen');
    });

    it('falls back to first allowed engine when default not in list', function () {
        Config::set('services.ocr_pipeline.engines', ['tesseract', 'qwen']);
        Config::set('services.ocr_pipeline.default_engine', 'invalid');
        expect(callDigitisation('defaultOcrEngine'))->toBe('tesseract');
    });
});

// ─── ocrFallbackPolicy ────────────────────────────────────────────────────────

describe('ocrFallbackPolicy', function () {
    it('accepts per_image policy', function () {
        Config::set('services.ocr_pipeline.fallback_policy', 'per_image');
        expect(callDigitisation('ocrFallbackPolicy'))->toBe('per_image');
    });

    it('accepts none policy', function () {
        Config::set('services.ocr_pipeline.fallback_policy', 'none');
        expect(callDigitisation('ocrFallbackPolicy'))->toBe('none');
    });

    it('defaults to per_image for invalid policy', function () {
        Config::set('services.ocr_pipeline.fallback_policy', 'something_else');
        expect(callDigitisation('ocrFallbackPolicy'))->toBe('per_image');
    });
});
