<?php

namespace App\Services;

use App\Models\ExtractJobImage;
use App\Models\HerbariumSheets;
use App\Support\PartialDate;

class HerbariumSheetIngestionService
{
    public function __construct(
        private readonly PlantSpeciesResolutionService $speciesResolver,
        private readonly GeonamePlaceLookupService $geonameLookup,
    ) {}

    /**
     * Publish (create or update) the herbarium_sheets row for a single
     * digitisation image from its OCR-edited details. plant_id is nullable,
     * so an unresolved species no longer blocks ingestion - the sheet is
     * still created/updated with every other field, just without plant_id/
     * scientific_name, and a warning is returned so the UI can flag it for
     * manual correction later. On an update, a failed resolution leaves the
     * existing plant_id untouched rather than clearing it.
     *
     * @param  array<string, string>  $editableDetails
     * @return array{sheet: ?HerbariumSheets, warning: ?string}
     */
    public function publishFromImage(ExtractJobImage $image, array $editableDetails): array
    {
        $speciesQuery = $this->speciesQuery($editableDetails);
        $species = $speciesQuery !== '' ? $this->speciesResolver->resolveOrCreate($speciesQuery) : null;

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

        $collectionDate = PartialDate::parse($editableDetails['collection_date'] ?? '');

        $attributes = array_filter([
            'family_name' => $this->nullableValue($editableDetails['family'] ?? null),
            'vernacular_name' => $this->nullableValue($editableDetails['vernacular_name'] ?? null),
            'identified_as' => $this->nullableValue($speciesQuery),
            'collector_name' => $this->nullableValue($editableDetails['collector'] ?? null),
            'locality' => $this->nullableValue($this->combineLocality($editableDetails)),
            'country' => $this->nullableValue($editableDetails['country'] ?? null),
            // also kept in locality above (as written on the label); this column is what can be filtered on
            'region' => $this->nullableValue($editableDetails['region'] ?? null),
            'sheet_thumbnail_path' => $image->thumbnail_path,
            'sheet_image_path' => $image->corrected_path ?? $image->thumbnail_path,
            'sheet_original_path' => $image->corrected_path ?? $image->thumbnail_path,
            // True pre-colour-correction original, always the raw upload - unlike
            // sheet_original_path above, which (despite its name) prefers the
            // corrected version. Lets pages offer an original/corrected toggle.
            'sheet_uncorrected_path' => $image->stored_path,
            'latitude' => $latitude,
            'longitude' => $longitude,
            'institution_name' => $this->nullableValue($editableDetails['institution'] ?? null),
            'collection_date' => $collectionDate?->date,
            'collection_date_precision' => $collectionDate?->precision,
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
                ? __('Species ":name" was not recognised in the World Flora Online registry. The sheet was still saved, but its species field needs to be set manually.', ['name' => $speciesQuery])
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

    private function nullableValue(?string $value): ?string
    {
        $trimmed = trim((string) $value);

        return $trimmed === '' ? null : $trimmed;
    }
}
