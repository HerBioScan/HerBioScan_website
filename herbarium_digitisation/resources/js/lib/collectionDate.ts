// Parses/formats the reduced-ISO collection_date strings this app's date
// picker (and digitisation_pipeline's pass1_regex.py, see find_dates()) use
// to represent a date that may only be known to year or year-month
// precision: "1985", "1985-06", "1985-06-19". Kept dependency-free and
// separate from the picker component itself, same split as lib/coordinates.ts
// alongside CoordinatePicker - this needs to run synchronously while laying
// out the form.
//
// herbarium_sheets.collection_date is a real SQL DATETIME column with no
// partial-date type (see app/Support/PartialDate.php on the backend), so a
// reduced value still ends up stored as a full date with day/month padded -
// but as a FIXED placeholder, never Carbon::parse()/strtotime()'s default of
// silently filling the gap with TODAY's date. This module is the frontend
// half of that same contract: it only ever proposes real calendar values
// (a day that exists in that year/month), never free text.

export type DatePrecision = 'year' | 'month' | 'day';

export type ParsedCollectionDate = {
    year: number;
    month: number | null; // 1-12, null = "unknown"
    day: number | null; // 1-31, null = "unknown"
    precision: DatePrecision;
};

const FULL = /^(\d{4})-(\d{2})-(\d{2})$/;
const YEAR_MONTH = /^(\d{4})-(\d{2})$/;
const YEAR_ONLY = /^(\d{4})$/;

export function parseCollectionDate(value: string): ParsedCollectionDate | null {
    const trimmed = value.trim();

    const full = trimmed.match(FULL);
    if (full) {
        return {
            year: Number(full[1]),
            month: Number(full[2]),
            day: Number(full[3]),
            precision: 'day',
        };
    }

    const yearMonth = trimmed.match(YEAR_MONTH);
    if (yearMonth) {
        return {
            year: Number(yearMonth[1]),
            month: Number(yearMonth[2]),
            day: null,
            precision: 'month',
        };
    }

    const yearOnly = trimmed.match(YEAR_ONLY);
    if (yearOnly) {
        return { year: Number(yearOnly[1]), month: null, day: null, precision: 'year' };
    }

    return null;
}

export function formatCollectionDate(
    year: number | null,
    month: number | null,
    day: number | null,
): string {
    if (year === null) return '';
    const y = String(year).padStart(4, '0');
    if (month === null) return y;
    const m = String(month).padStart(2, '0');
    if (day === null) return `${y}-${m}`;
    const d = String(day).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

export function daysInMonth(year: number, month: number): number {
    return new Date(year, month, 0).getDate();
}

export const MONTH_LABELS = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/**
 * Formats a stored collection_date value for a human to read - "1985",
 * "Jun 1985" or "19 Jun 1985" - instead of printing the reduced-ISO storage
 * string (or the SQL column's own padded-with-a-placeholder full date)
 * verbatim. Used wherever this value reaches someone who isn't editing it,
 * most importantly the printed label itself (resources/js/lib/pdf/
 * fillHerbariumLabel.ts draws field values exactly as given, with no
 * reformatting of its own).
 */
export function formatCollectionDateForDisplay(value: string): string {
    const parsed = parseCollectionDate(value);
    if (!parsed) return value; // legacy free text that isn't one of our 3 shapes - print verbatim

    const { year, month, day } = parsed;
    if (month === null) return String(year);

    const monthLabel = MONTH_LABELS[month - 1];
    if (day === null) return `${monthLabel} ${year}`;

    return `${day} ${monthLabel} ${year}`;
}
