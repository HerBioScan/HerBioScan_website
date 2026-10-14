<?php

namespace App\Services;

use App\Models\PlantSpecies;
use App\Models\SpeciesAttribute;
use Illuminate\Support\Facades\DB;

/**
 * Imports the morphological attribute vocabulary and per-species multi-hot
 * assignments from database/data/ground_truth.json.
 */
class SpeciesAttributeImportService
{
    // Longest-first so "leaf blade" wins over "leaf".
    private const CATEGORIES = [
        'leaf texture', 'leaf surface', 'leaf blade', 'leaf base', 'leaf apex', 'leaf margin',
        'lateral veins', 'intercostal venation', 'midrib', 'petiole', 'habit',
    ];

    /**
     * @return array{attributes:int, species_matched:int, links:int, unmatched:string[]}
     */
    public function import(?string $path = null): array
    {
        $path ??= base_path('database/data/ground_truth.json');
        $data = json_decode(file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);
        $names = $data['attributes'] ?? [];

        return DB::transaction(function () use ($data, $names) {
            $idsByIndex = [];
            foreach ($names as $i => $name) {
                $idsByIndex[$i] = SpeciesAttribute::updateOrCreate(
                    ['name' => $name],
                    ['category' => $this->categoryFor($name)],
                )->attribute_id;
            }

            $plantsByBinomial = PlantSpecies::query()->get(['plant_id', 'scientific_name'])
                ->groupBy(fn ($p) => $this->binomial($p->scientific_name));

            $matched = 0;
            $links = 0;
            $unmatched = [];

            foreach ($data['species'] ?? [] as $speciesName => $entry) {
                $plants = $plantsByBinomial->get($this->binomial($speciesName));
                if (!$plants) {
                    $unmatched[] = $speciesName;
                    continue;
                }

                $attributeIds = [];
                foreach ($entry['multihot'] ?? [] as $i => $bit) {
                    if ($bit && isset($idsByIndex[$i])) {
                        $attributeIds[] = $idsByIndex[$i];
                    }
                }

                foreach ($plants as $plant) {
                    $plant->traits()->sync($attributeIds);
                }
                $matched++;
                $links += count($attributeIds);
            }

            return [
                'attributes' => count($names),
                'species_matched' => $matched,
                'links' => $links,
                'unmatched' => $unmatched,
            ];
        });
    }

    private function categoryFor(string $name): ?string
    {
        foreach (self::CATEGORIES as $category) {
            if (str_starts_with($name, $category.' ')) {
                return $category;
            }
        }

        return explode(' ', $name)[0] ?: null;
    }

    private function binomial(?string $name): string
    {
        return mb_strtolower(implode(' ', array_slice(preg_split('/\s+/', trim((string) $name)), 0, 2)));
    }
}
