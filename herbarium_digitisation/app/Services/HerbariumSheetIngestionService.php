<?php

namespace App\Services;

use App\Models\ExtractJobImage;
use App\Models\HerbariumSheets;
use Carbon\Carbon;

class HerbariumSheetIngestionService
{
    public function __construct(
        private readonly PlantSpeciesResolutionService $speciesResolver,
        private readonly GeonamePlaceLookupService $geonameLookup,
    ) {
    }

    /**
     * Publish (create or update) the herbarium_sheets row for a single
     * digitisation image from its OCR-edited details. plant_id is a required
     * FK, so a sheet is only created once a species resolves; on an update,
     * a failed resolution leaves the existing plant_id untouched rather than
     * blocking the rest of the field updates.
     *
     * @param  array<string, string>  $editableDetails
     * @return array{sheet: ?HerbariumSheets, warning: ?string}
     */
    public function publishFromImage(ExtractJobImage $image, array $editableDetails): array
    {
        $existing = HerbariumSheets::where('source_image_id', $image->image_id)->first();

        $speciesQuery = $this->speciesQuery($editableDetails);
        $species = $speciesQuery !== '' ? $this->speciesResolver->resolveOrCreate($speciesQuery) : null;

        if (!$species && !$existing) {
            return [
                'sheet' => null,
                'warning' => $speciesQuery !== ''
                    ? "Species \"{$speciesQuery}\" was not recognized in the World Flora Online registry, so no herbarium sheet was created."
                    : 'No species was provided, so no herbarium sheet was created.',
            ];
        }

        [$latitude, $longitude] = $this->parseCoordinates($editableDetails['coordinates'] ?? '');
        if ($latitude === null || $longitude === null) {
            // Re-resolves from the (possibly human-edited) details being saved now,
            // rather than reusing the image's resolved_latitude/longitude from the
            // OCR callback - those could be stale if region/locality were corrected
            // during review.
            $resolved = $this->geonameLookup->resolveCoordinatesFromFields($editableDetails);
            $latitude = $resolved['latitude'];
            $longitude = $resolved['longitude'];
        }

        $attributes = array_filter([
            'family_name' => $this->nullableValue($editableDetails['family'] ?? null),
            'identified_as' => $this->nullableValue($speciesQuery),
            'collector_name' => $this->nullableValue($editableDetails['collector'] ?? null),
            'locality' => $this->nullableValue($this->combineLocality($editableDetails)),
            'country' => $this->nullableValue($editableDetails['country'] ?? null),
            'sheet_thumbnail_path' => $image->thumbnail_path,
            'sheet_image_path' => $image->corrected_path ?? $image->thumbnail_path,
            'sheet_original_path' => $image->corrected_path ?? $image->thumbnail_path,
            'latitude' => $latitude,
            'longitude' => $longitude,
            'institution_name' => $this->nullableValue($editableDetails['institution'] ?? null),
            'collection_date' => $this->parseDate($editableDetails['collection_date'] ?? ''),
            'modified_date' => now(),
        ], fn ($value) => $value !== null);

        if ($species) {
            $attributes['plant_id'] = $species->plant_id;
            $attributes['scientific_name'] = $species->scientific_name;
        }

        $sheet = HerbariumSheets::updateOrCreate(
            ['source_image_id' => $image->image_id],
            $attributes,
        );

        return ['sheet' => $sheet, 'warning' => $species ? null : (
            $speciesQuery !== ''
                ? "Species \"{$speciesQuery}\" was not recognized -- the herbarium sheet's species was left unchanged."
                : null
        )];
    }

    public function removeForImage(ExtractJobImage $image): bool
    {
        return HerbariumSheets::where('source_image_id', $image->image_id)->delete() > 0;
    }

    private function speciesQuery(array $editableDetails): string
    {
        $species = trim((string) ($editableDetails['species'] ?? ''));
        if ($species !== '') {
            return $species;
        }

        $genus = trim((string) ($editableDetails['genus'] ?? ''));
        return $genus;
    }

    private function combineLocality(array $editableDetails): ?string
    {
        $locality = trim((string) ($editableDetails['locality'] ?? ''));
        $region = trim((string) ($editableDetails['region'] ?? ''));

        return trim(implode(', ', array_filter([$locality, $region], fn ($part) => $part !== ''))) ?: null;
    }

    /**
     * @return array{0: ?float, 1: ?float}
     */
    private function parseCoordinates(string $raw): array
    {
        if (preg_match('/(-?\d{1,3}(?:\.\d+)?)[,\s]+(-?\d{1,3}(?:\.\d+)?)/', $raw, $matches)) {
            return [(float) $matches[1], (float) $matches[2]];
        }

        return [null, null];
    }

    private function parseDate(string $raw): ?Carbon
    {
        $raw = trim($raw);
        if ($raw === '') {
            return null;
        }

        try {
            return Carbon::parse($raw);
        } catch (\Throwable) {
            return null;
        }
    }

    private function nullableValue(?string $value): ?string
    {
        $trimmed = trim((string) $value);
        return $trimmed === '' ? null : $trimmed;
    }
}
