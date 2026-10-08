<?php

namespace App\Services;

use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class GeonamePlaceLookupService
{
    private const FUZZY_LIMIT = 5;
    private const FUZZY_MIN_SIMILARITY = 0.3;

    private const SELECT_COLUMNS = [
        'geoname_id', 'name', 'ascii_name', 'latitude', 'longitude',
        'feature_class', 'feature_code', 'country_code',
        'admin1_code', 'admin2_code', 'admin3_code', 'admin4_code',
    ];

    /**
     * Resolve a free-text place name — current or historical/alternate spelling —
     * to its current canonical name and coordinates.
     *
     * @param  bool  $allowFuzzy  Set false for a "hard search": only exact matches
     *                            (name / ascii_name / alternate_name) are tried, and
     *                            the trigram-similarity fallback is skipped entirely.
     *                            Used by automatic callers (e.g. post-inference
     *                            geocoding) that want a precise hit or nothing,
     *                            never a ranked guess.
     */
    public function resolve(string $query, ?string $countryCode = 'MY', bool $allowFuzzy = true): array
    {
        $query = trim(preg_replace('/\s+/', ' ', $query));

        if ($query === '') {
            return ['query' => $query, 'found' => false, 'matches' => []];
        }

        $tiers = [
            fn () => $this->matchByName($query, $countryCode),
            fn () => $this->matchByAsciiName($query, $countryCode),
            fn () => $this->matchByAlternateName($query, $countryCode),
        ];

        if ($allowFuzzy) {
            $tiers[] = fn () => $this->matchByFuzzy($query, $countryCode);
        }

        foreach ($tiers as $tier) {
            $matches = $tier();
            if ($matches !== null) {
                return ['query' => $query, 'found' => true, 'matches' => $matches->all()];
            }
        }

        return ['query' => $query, 'found' => false, 'matches' => []];
    }

    /**
     * Hard search only — exact name/ascii_name/alternate_name match, no fuzzy
     * fallback. Convenience wrapper around resolve() for callers that always
     * want this behaviour (e.g. automatic geocoding after inference).
     */
    public function resolveExact(string $query, ?string $countryCode = 'MY'): array
    {
        return $this->resolve($query, $countryCode, allowFuzzy: false);
    }

    /**
     * Automatic post-inference geocoding policy, shared by every caller that
     * wants "the specimen's coordinates" out of extracted OCR fields rather
     * than a raw place-name query: try `region` first (herbarium labels tend
     * to name a region/district that matches a geonames entry more cleanly
     * than a street-level locality), then `locality`. Hard search only, since
     * nothing reviews this before it's stored — a close-but-wrong fuzzy hit
     * would silently mislocate the specimen. The raw OCR text itself is never
     * used as a query: it is a multi-line paragraph, not a place name, so an
     * exact match against it would never succeed.
     *
     * @param  array<string, mixed>  $fields  e.g. ner_output or editable_details —
     *                                        anything with 'region'/'locality' keys.
     * @return array{latitude: ?float, longitude: ?float, source: ?string}
     */
    public function resolveCoordinatesFromFields(array $fields, ?string $countryCode = 'MY'): array
    {
        foreach (['region', 'locality'] as $source) {
            $placeName = trim((string) ($fields[$source] ?? ''));
            if ($placeName === '') {
                continue;
            }

            $match = $this->resolveExact($placeName, $countryCode)['matches'][0] ?? null;
            if ($match !== null && $match['latitude'] !== null && $match['longitude'] !== null) {
                return ['latitude' => $match['latitude'], 'longitude' => $match['longitude'], 'source' => $source];
            }
        }

        return ['latitude' => null, 'longitude' => null, 'source' => null];
    }

    private function matchByName(string $query, ?string $countryCode): ?Collection
    {
        $rows = $this->baseQuery($countryCode)->where('name', $query)->get();

        return $rows->isEmpty() ? null : $rows->map(fn ($row) => $this->format($row, 'name', $row->name));
    }

    private function matchByAsciiName(string $query, ?string $countryCode): ?Collection
    {
        $rows = $this->baseQuery($countryCode)->where('ascii_name', $query)->get();

        return $rows->isEmpty() ? null : $rows->map(fn ($row) => $this->format($row, 'ascii_name', $row->ascii_name));
    }

    /**
     * A query matching a row's alternate name (a historical spelling, colonial-era
     * transliteration, or other variant) resolves to that row's `name` column,
     * which GeoNames always keeps as the current official name — this tier is
     * the actual "past name -> current name" translation.
     */
    private function matchByAlternateName(string $query, ?string $countryCode): ?Collection
    {
        $rows = DB::table('geoname_alternate_names as a')
            ->join('geonames as g', 'g.geoname_id', '=', 'a.geoname_id')
            ->select(array_map(fn ($column) => "g.{$column}", self::SELECT_COLUMNS))
            ->addSelect('a.alternate_name')
            ->where('a.alternate_name', $query)
            ->when($countryCode, fn ($q) => $q->where('g.country_code', $countryCode))
            ->get();

        return $rows->isEmpty() ? null : $rows->map(fn ($row) => $this->format($row, 'alternate_name', $row->alternate_name));
    }

    /**
     * Trigram-similarity fallback for OCR misreads that don't exact-match anything
     * (e.g. "Larigkawi" for "Langkawi"). Returned as ranked suggestions, not an
     * auto-selected result — callers should treat these as lower confidence.
     */
    private function matchByFuzzy(string $query, ?string $countryCode): ?Collection
    {
        $byName = $this->baseQuery($countryCode)
            ->selectRaw("'name' as matched_via, name as matched_text, similarity(name, ?) as score", [$query])
            ->whereRaw('similarity(name, ?) > ?', [$query, self::FUZZY_MIN_SIMILARITY]);

        $byAsciiName = $this->baseQuery($countryCode)
            ->selectRaw("'ascii_name' as matched_via, ascii_name as matched_text, similarity(ascii_name, ?) as score", [$query])
            ->whereRaw('similarity(ascii_name, ?) > ?', [$query, self::FUZZY_MIN_SIMILARITY]);

        $byAlternateName = DB::table('geoname_alternate_names as a')
            ->join('geonames as g', 'g.geoname_id', '=', 'a.geoname_id')
            ->select(array_map(fn ($column) => "g.{$column}", self::SELECT_COLUMNS))
            ->selectRaw("'alternate_name' as matched_via, a.alternate_name as matched_text, similarity(a.alternate_name, ?) as score", [$query])
            ->when($countryCode, fn ($q) => $q->where('g.country_code', $countryCode))
            ->whereRaw('similarity(a.alternate_name, ?) > ?', [$query, self::FUZZY_MIN_SIMILARITY]);

        // Oversample before limiting: the same place can appear once per matching
        // column (name/ascii_name/alternate_name), so dedupe by geoname_id first —
        // rows already arrive best-score-first, so `unique` keeps the best one.
        $rows = $byName->unionAll($byAsciiName)->unionAll($byAlternateName)
            ->orderByDesc('score')
            ->limit(self::FUZZY_LIMIT * 3)
            ->get()
            ->unique('geoname_id')
            ->values()
            ->take(self::FUZZY_LIMIT);

        return $rows->isEmpty() ? null : $rows->map(
            fn ($row) => $this->format($row, $row->matched_via, $row->matched_text, (float) $row->score)
        );
    }

    private function baseQuery(?string $countryCode): \Illuminate\Database\Query\Builder
    {
        return DB::table('geonames')
            ->select(self::SELECT_COLUMNS)
            ->when($countryCode, fn ($q) => $q->where('country_code', $countryCode));
    }

    private function format(object $row, string $matchedVia, ?string $matchedText, ?float $score = null): array
    {
        return [
            'geoname_id' => (int) $row->geoname_id,
            'current_name' => $row->name,
            'matched_via' => $matchedVia,
            'matched_text' => $matchedText,
            'latitude' => $row->latitude !== null ? (float) $row->latitude : null,
            'longitude' => $row->longitude !== null ? (float) $row->longitude : null,
            'feature_class' => $row->feature_class,
            'feature_code' => $row->feature_code,
            'country_code' => $row->country_code,
            'admin1_code' => $row->admin1_code,
            'admin2_code' => $row->admin2_code,
            'admin3_code' => $row->admin3_code,
            'admin4_code' => $row->admin4_code,
            'score' => $score !== null ? round($score, 3) : 1.0,
        ];
    }
}
