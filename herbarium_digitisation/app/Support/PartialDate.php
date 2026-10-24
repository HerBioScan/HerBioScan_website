<?php

namespace App\Support;

use Carbon\Carbon;

/**
 * A collection_date value that may only be known to year or year-month
 * precision - herbarium labels routinely show just "June 1985" or "1985"
 * (see digitisation_pipeline's resources/categorization_guide/rules/
 * collection_date_formats.yaml). herbarium_sheets.collection_date is a real
 * SQL DATETIME column and has no partial-date type, so a reduced value is
 * still stored as a full date (day/month padded to 1) - but padded with a
 * FIXED placeholder, and collection_date_precision records which parts of
 * that stored date are real. The dangerous alternative - handing a bare
 * "1985" to Carbon::parse()/strtotime() - fills the missing month/day with
 * TODAY's, silently and non-reproducibly, which is exactly the kind of
 * invented-looking-objective value this class exists to avoid.
 */
final class PartialDate
{
    public const PRECISION_YEAR = 'year';
    public const PRECISION_MONTH = 'month';
    public const PRECISION_DAY = 'day';

    private function __construct(
        public readonly Carbon $date,
        public readonly string $precision,
    ) {
    }

    /**
     * Strictly matches the three reduced-ISO shapes this app's own date
     * picker (and digitisation_pipeline's pass1_regex.py) ever produce:
     * "YYYY", "YYYY-MM", "YYYY-MM-DD". Anything else - including legacy
     * free text typed before this picker existed - falls back to
     * Carbon::parse(), same best-effort behaviour as before this existed;
     * that path is never reached by anything saved through the picker.
     */
    public static function parse(string $raw): ?self
    {
        $raw = trim($raw);
        if ($raw === '') {
            return null;
        }

        if (preg_match('/^\d{4}$/', $raw)) {
            return new self(Carbon::create((int) $raw, 1, 1)->startOfDay(), self::PRECISION_YEAR);
        }

        if (preg_match('/^(\d{4})-(\d{2})$/', $raw, $m)) {
            $month = (int) $m[2];
            if ($month < 1 || $month > 12) {
                return null;
            }
            return new self(Carbon::create((int) $m[1], $month, 1)->startOfDay(), self::PRECISION_MONTH);
        }

        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $raw)) {
            try {
                return new self(Carbon::createFromFormat('Y-m-d', $raw)->startOfDay(), self::PRECISION_DAY);
            } catch (\Throwable) {
                return null;
            }
        }

        try {
            return new self(Carbon::parse($raw), self::PRECISION_DAY);
        } catch (\Throwable) {
            return null;
        }
    }

    /** "1985" / "Jun 1985" / "19 Jun 1985" - never shows a fabricated day or month. */
    public function toDisplayString(): string
    {
        return match ($this->precision) {
            self::PRECISION_YEAR => $this->date->format('Y'),
            self::PRECISION_MONTH => $this->date->format('M Y'),
            default => $this->date->format('d M Y'),
        };
    }
}
