<?php

namespace App\Services;

use App\Models\WfoName;
use App\Models\WfoTaxon;
use Illuminate\Support\Collection;

class WfoSpeciesLookupService
{
    /**
     * Check whether a species name is an accepted name, a synonym, or unknown.
     */
    public function check(string $query): array
    {
        $query = trim(preg_replace('/\s+/', ' ', $query));

        $matches = $this->findMatches($query);

        if ($matches->isEmpty()) {
            return ['query' => $query, 'found' => false, 'matches' => []];
        }

        $results = $matches->map(function (WfoName $name) {
            $entry = [
                'name_id' => $name->id,
                'scientific_name' => (string) $name->scientific_name,
                'authorship' => $name->authorship,
                'rank' => $name->rank,
            ];

            if ($name->acceptedTaxon) {
                $entry['status'] = 'ACCEPTED';
                $entry['taxon_id'] = $name->acceptedTaxon->id;
                $entry['accepted_name'] = null;
                $entry['synonyms'] = $this->siblingSynonyms($name->acceptedTaxon, $name->id);
            } elseif ($name->synonymRecords->isNotEmpty()) {
                $entry['status'] = 'SYNONYM';
                $entry['taxon_id'] = null;
                $entry['accepted_name'] = $name->synonymRecords
                    ->map(function ($synonym) {
                        $taxon = $synonym->acceptedTaxon;
                        if (!$taxon || !$taxon->name) {
                            return null;
                        }

                        return [
                            'scientific_name' => (string) $taxon->name->scientific_name,
                            'authorship' => $taxon->name->authorship,
                            'taxon_id' => $taxon->id,
                        ];
                    })
                    ->filter()
                    ->values()
                    ->all();
                $entry['synonyms'] = $this->siblingSynonyms(
                    $name->synonymRecords->first()?->acceptedTaxon,
                    $name->id,
                );
            } else {
                $entry['status'] = 'UNPLACED';
                $entry['taxon_id'] = null;
                $entry['accepted_name'] = null;
                $entry['synonyms'] = [];
            }

            return $entry;
        });

        return ['query' => $query, 'found' => true, 'matches' => $results->all()];
    }

    /**
     * Other names that are also synonyms of the given accepted taxon,
     * excluding the name currently being looked up.
     */
    private function siblingSynonyms(?WfoTaxon $taxon, string $excludeNameId): array
    {
        if (!$taxon) {
            return [];
        }

        return $taxon->synonyms
            ->filter(fn ($synonym) => $synonym->name_id !== $excludeNameId && $synonym->name)
            ->map(fn ($synonym) => [
                'scientific_name' => (string) $synonym->name->scientific_name,
                'authorship' => $synonym->name->authorship,
            ])
            ->unique('scientific_name')
            ->values()
            ->all();
    }

    private function findMatches(string $query): Collection
    {
        $with = [
            'acceptedTaxon.synonyms.name',
            'synonymRecords.acceptedTaxon.name',
            'synonymRecords.acceptedTaxon.synonyms.name',
        ];

        $exact = WfoName::query()->with($with)->where('scientific_name', $query)->get();
        if ($exact->isNotEmpty()) {
            return $exact;
        }

        $tokens = explode(' ', $query);
        if (count($tokens) >= 2) {
            [$genus, $epithet] = [$tokens[0], $tokens[1]];

            $fallback = WfoName::query()
                ->with($with)
                ->where('genus', $genus)
                ->where('specific_epithet', $epithet)
                ->where('rank', 'species')
                ->get();

            if ($fallback->isNotEmpty()) {
                return $fallback;
            }
        }

        return collect();
    }
}
