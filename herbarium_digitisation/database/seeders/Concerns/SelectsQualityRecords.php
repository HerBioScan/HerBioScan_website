<?php

namespace Database\Seeders\Concerns;

/**
 * Shared record-selection logic for HerbariumSheetsSeeder and FieldPhotosSeeder.
 *
 * Both seeders need the same shape of decision: pick N GBIF-sourced records
 * that are clean enough to seed, while guaranteeing every plant species gets
 * at least one record when the source data allows it.
 */
trait SelectsQualityRecords
{
    /**
     * @param  array<int, array<string, mixed>>  $records  Decoded JSON rows.
     * @param  string  $idField  e.g. 'sheet_id' or 'photo_id'.
     * @param  array<int, string>  $hardFields  Fields that must be non-empty on every eligible record (should include the image field).
     * @param  array<int, string>  $scoreFields  Optional fields that raise a record's completeness score when present.
     * @param  array<int, int>  $allSpeciesIds  Every plant_id that should get at least one record if the data allows it.
     * @return array<int, array<string, mixed>>
     */
    protected function selectQualityRecords(
        array $records,
        string $idField,
        array $hardFields,
        array $scoreFields,
        array $allSpeciesIds,
        int $target,
    ): array {
        $eligible = [];

        foreach ($records as $record) {
            if (empty($record['collection_date']) || empty($record['modified_date'])) {
                continue;
            }

            if ($record['collection_date'] === $record['modified_date']) {
                continue;
            }

            $failsHardField = false;
            foreach ($hardFields as $field) {
                if (empty($record[$field])) {
                    $failsHardField = true;
                    break;
                }
            }
            if ($failsHardField) {
                continue;
            }

            $score = 0;
            foreach ($scoreFields as $field) {
                if (!empty($record[$field])) {
                    $score++;
                }
            }
            $record['_score'] = $score;

            $eligible[] = $record;
        }

        usort($eligible, function (array $a, array $b) use ($idField) {
            return $b['_score'] <=> $a['_score'] ?: $a[$idField] <=> $b[$idField];
        });

        $bestPerSpecies = [];
        foreach ($eligible as $record) {
            $plantId = $record['plant_id'];
            if (!isset($bestPerSpecies[$plantId])) {
                $bestPerSpecies[$plantId] = $record;
            }
        }

        $selected = [];
        $usedIds = [];
        foreach ($allSpeciesIds as $plantId) {
            if (isset($bestPerSpecies[$plantId])) {
                $record = $bestPerSpecies[$plantId];
                $selected[] = $record;
                $usedIds[$record[$idField]] = true;
            }
        }

        foreach ($eligible as $record) {
            if (count($selected) >= $target) {
                break;
            }
            if (isset($usedIds[$record[$idField]])) {
                continue;
            }
            $selected[] = $record;
            $usedIds[$record[$idField]] = true;
        }

        usort($selected, fn (array $a, array $b) => $a[$idField] <=> $b[$idField]);

        return array_slice($selected, 0, $target);
    }
}
