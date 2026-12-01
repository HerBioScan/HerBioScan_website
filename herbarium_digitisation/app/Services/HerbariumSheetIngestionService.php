<?php

namespace App\Services;

use App\Models\ExtractJobImage;
use App\Models\HerbariumSheetEdit;
use App\Models\HerbariumSheets;
use App\Models\PlantSpecies;
use App\Support\PartialDate;
use Illuminate\Support\Carbon;

class HerbariumSheetIngestionService
{
    // Columns worth surfacing in a sheet's edit history - the same ones
    // AnnotationController::SHEET_FIELD_MAP tracks for the manual-annotation
    // path, so a sheet's history reads the same regardless of which editor
    // (this one, from digitisation1.tsx, or that one) touched it.
    private const LOGGED_SHEET_COLUMNS = [
        'scientific_name',
        'genus',
        'family_name',
        'vernacular_name',
        'country',
        'region',
        'locality',
        'elevation',
        'coordinates',
        'institution_name',
        'collector_name',
        'collection_date',
        'collection_date_precision',
    ];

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
     * @param  ?int  $editedBy  When given, and a sheet already existed for this image, the
     *                          fields actually changed are written to herbarium_sheet_edits
     *                          (see LOGGED_SHEET_COLUMNS) - same history trail the manual
     *                          annotation editor keeps. Null (the default) skips logging
     *                          entirely, for the one call site (AnnotationController's own
     *                          first-save-creates-the-sheet path) that already records the
     *                          "edited by" fact its own way and would otherwise double up.
     * @return array{sheet: ?HerbariumSheets, warning: ?string}
     */
    public function publishFromImage(ExtractJobImage $image, array $editableDetails, ?int $editedBy = null): array
    {
        $speciesQuery = $this->speciesQuery($editableDetails);

        // The species picker (SpeciesPicker.tsx) only ever commits an
        // existing catalog row, carrying its id alongside the display text -
        // trust that id over re-deriving one from text, which is both exact
        // (no ambiguity between e.g. "Rosa chinensis" and "Rosa chinensis
        // var. minima") and immune to catalog rows that happen to share a
        // binomial. Falls back to the old free-text resolution for callers
        // that never went through the picker (e.g. a fresh OCR pass with no
        // human review yet, or LinkFigureSheets).
        $species = $this->resolveSpeciesById($editableDetails['species_plant_id'] ?? null)
            ?? ($speciesQuery !== '' ? $this->speciesResolver->resolveOrCreate($speciesQuery) : null);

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
            'genus' => $this->nullableValue($editableDetails['genus'] ?? null),
            'family_name' => $this->nullableValue($editableDetails['family'] ?? null),
            'vernacular_name' => $this->nullableValue($editableDetails['vernacular_name'] ?? null),
            'identified_as' => $this->nullableValue($speciesQuery),
            'collector_name' => $this->nullableValue($editableDetails['collector'] ?? null),
            'locality' => $this->nullableValue($this->combineLocality($editableDetails)),
            'country' => $this->nullableValue($editableDetails['country'] ?? null),
            // also kept in locality above (as written on the label); this column is what can be filtered on
            'region' => $this->nullableValue($editableDetails['region'] ?? null),
            'elevation' => $this->nullableValue($editableDetails['elevation'] ?? null),
            // The raw text as corrected, kept alongside the parsed latitude/longitude
            // below - same split AnnotationController's own SHEET_FIELD_MAP keeps.
            'coordinates' => $this->nullableValue($editableDetails['coordinates'] ?? null),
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

        // Fetched before updateOrCreate touches the row - updateOrCreate finds
        // and saves its own model instance, so this one is left holding the
        // pre-save values to diff against.
        $existing = $editedBy !== null
            ? HerbariumSheets::where('source_image_id', $image->image_id)->first()
            : null;

        $sheet = HerbariumSheets::updateOrCreate(
            ['source_image_id' => $image->image_id],
            $attributes,
        );

        if ($existing !== null) {
            $this->logEdit($existing, $attributes, $sheet, $editedBy);
        }

        HerbariumSheets::forgetMapCache();

        return ['sheet' => $sheet, 'warning' => $species ? null : (
            $speciesQuery !== ''
                ? __('Species ":name" was not recognised in the World Flora Online registry. The sheet was still saved, but its species field needs to be set manually.', ['name' => $speciesQuery])
                : null
        )];
    }

    /**
     * Record what actually changed on an already-existing sheet, same as
     * AnnotationController::syncToHerbariumSheet()'s diff - a field the
     * annotator left matching what was already there isn't a real edit and
     * shouldn't clutter the history with a no-op row.
     *
     * @param  array<string, mixed>  $attributes
     */
    private function logEdit(HerbariumSheets $before, array $attributes, HerbariumSheets $sheet, int $editedBy): void
    {
        $changes = [];

        foreach (self::LOGGED_SHEET_COLUMNS as $column) {
            if (! array_key_exists($column, $attributes)) {
                continue;
            }

            $oldValue = $before->getAttribute($column);
            $oldValue = $oldValue instanceof \DateTimeInterface
                ? Carbon::instance($oldValue)->toDateString()
                : $oldValue;
            $newValue = $attributes[$column];
            $newValue = $newValue instanceof \DateTimeInterface
                ? Carbon::instance($newValue)->toDateString()
                : $newValue;

            // A sheet saved before collection_date_precision existed has it
            // null, which (per that column's own migration) means "assume
            // day" - the same precision re-saving an untouched full date
            // always resolves to.
            if ($column === 'collection_date_precision') {
                $oldValue ??= PartialDate::PRECISION_DAY;
            }

            if ((string) $oldValue !== (string) $newValue) {
                $changes[$column] = ['old' => $oldValue, 'new' => $newValue];
            }
        }

        if ($changes === []) {
            return;
        }

        HerbariumSheetEdit::create([
            'sheet_id' => $sheet->sheet_id,
            'edited_by' => $editedBy,
            'changes' => $changes,
            'edited_at' => now(),
        ]);

        $sheet->update(['last_annotated_at' => now(), 'last_annotated_by' => $editedBy]);
    }

    public function removeForImage(ExtractJobImage $image): bool
    {
        $removed = HerbariumSheets::where('source_image_id', $image->image_id)->delete() > 0;

        if ($removed) {
            HerbariumSheets::forgetMapCache();
        }

        return $removed;
    }

    /** @param  mixed  $rawPlantId  Whatever came through editable_details['species_plant_id'] - a numeric string, or absent/blank. */
    private function resolveSpeciesById(mixed $rawPlantId): ?PlantSpecies
    {
        $id = trim((string) $rawPlantId);

        return $id !== '' && ctype_digit($id) ? PlantSpecies::find((int) $id) : null;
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
     * Public - also called from AnnotationController::syncToHerbariumSheet()
     * so its free-text "coordinates" edits parse into latitude/longitude too
     * (see that call site for why: those are the columns MapController's pin
     * placement actually reads, not the raw "coordinates" text column).
     *
     * @return array{0: ?float, 1: ?float}
     */
    public function parseCoordinates(string $raw): array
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
