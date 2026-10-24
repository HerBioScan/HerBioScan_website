import re
from datetime import date, datetime
from typing import Optional

from dateutil import parser as _dtparser

from .schema import Candidate

_DMS = (
    r"\d{1,3}\s*[°º]\s*\d{1,2}(?:\s*['′’]\s*(?:\d{1,2}(?:\.\d+)?\s*(?:\"|″|'')?)?)?\s*[NSEW]"
)
COORDINATES = re.compile(
    rf"{_DMS}(?:[\s,;/]+{_DMS})?"
    r"|-?\d{1,2}\.\d{3,}\s*[°]?\s*[NS]?[\s,;/]+-?\d{1,3}\.\d{3,}\s*[°]?\s*[EW]?",
    re.IGNORECASE,
)

ELEVATION = re.compile(
    r"(?:alt(?:itude)?\.?|elev(?:ation)?\.?)?\s*:?\s*"
    r"\b\d{1,5}(?:\s*[-–]\s*\d{1,5})?\s*(?:m\b|m\.|meters?|metres?|ft\b|feet)",
    re.IGNORECASE,
)

# Month name or abbreviation, tolerating truncations like "Novemb." and "Sept."
_M = (
    r"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]{0,6}\.?"
)
_DAY = r"\d{1,2}(?:st|nd|rd|th)?"
_DAY_RANGE = rf"{_DAY}(?:\s*[-–]\s*\d{{1,2}})?"
_ROMAN_MONTH = r"(?:XII|XI|X|IX|VIII|VII|VI|IV|V|III|II|I)"

# (label, pattern). Labels document the format families; see
# resources/categorization_guide/rules/collection_date_formats.yaml.
DATE_PATTERNS = [
    # 8 May 1961 | 17 Aug. 1976 | 10-12 June 1985 | 16-Jan-1990 | 30 March 2002
    ("day_month_year", re.compile(rf"\b{_DAY_RANGE}[\s.\-/]*{_M}[\s.,\-/]*\d{{2,4}}\b", re.I)),
    # June 3, 1947 | Jul. 30 1997 | April. 2 1890 | June 10-12, 1985
    ("month_day_year", re.compile(rf"\b{_M}\s*{_DAY_RANGE},?\s+\d{{4}}\b", re.I)),
    # June 1985 | Apr 2004 | OCTOBER 1922
    ("month_year", re.compile(rf"\b{_M},?\s+\d{{4}}\b", re.I)),
    # 14.6.66 | 8.4.1997 | 19/9/94 | 4-4-29 | 30,10,69 (same separator twice; "16. 2. 1935" too)
    ("numeric_same_sep", re.compile(r"\b\d{1,4}([.,/\-])\s?\d{1,2}\1\s?\d{1,4}\b")),
    # 30/9-1940 | 30.9-1940
    ("numeric_mixed_sep", re.compile(r"\b\d{1,2}[/.]\d{1,2}[\-–]\d{4}\b")),
    # 6/XI/16 | 12.IV.1998 | 3 IX 1955   (case-sensitive: roman numerals are uppercase)
    ("roman_month", re.compile(rf"\b\d{{1,2}}\s?[./\-]?\s?{_ROMAN_MONTH}\s?[./\-]?\s?\d{{2,4}}\b")),
]

# A bare year, e.g. "1985" with nothing else - format guide calls this "a
# weak date; use it only if nothing better appears" (see find_dates()). The
# lookahead keeps it from firing on an elevation reading that happens to
# fall in a plausible specimen-collection year range ("Alt. 1950 m"); a
# second check against ELEVATION's own spans in find_dates() catches the
# rest (units separated from the number by more than the lookahead covers).
YEAR_ONLY = re.compile(
    r"\b(1[789]\d{2}|20\d{2})\b(?!\s*(?:m\b|m\.|meters?|metres?|ft\b|feet))",
    re.IGNORECASE,
)

# How much of a resolved date each pattern family actually attests to - a
# "month_year" match ("June 1985") never saw a day digit, so its parsed date
# only has a fabricated day=1 standing in for "unknown"; _reduced_iso() uses
# this to strip that fabrication back out before anything downstream (this
# pipeline's canonical/locked value, Laravel's collection_date column) can
# mistake it for an observed day.
_PRECISION_BY_LABEL = {
    "day_month_year": "day",
    "month_day_year": "day",
    "month_year": "month",
    "numeric_same_sep": "day",
    "numeric_mixed_sep": "day",
    "roman_month": "day",
    "year_only": "year",
}

BINOMIAL = re.compile(
    r"\b([A-Z][a-z]{2,})\s+(?:(?:aff|cf|sp|subsp|var)\.?\s+)?([a-z][a-z\-]{2,})\b"
)

INSTITUTION = re.compile(
    r"\b(?:herbarium|herbier|herbario|botanic(?:al)?\s+gardens?|university|museum|"
    r"institute|arboretum)\b[^\n]{0,60}",
    re.IGNORECASE,
)

COLLECTOR = re.compile(
    r"\b(?:coll(?:ected|ector)?s?\.?|leg\.?)\s*(?:by)?\s*[:.]?\s*([A-Z](?:(?!\s{2,})[^\n]){2,60})",
    re.IGNORECASE,
)

# Words that make a capitalised word pair look like a binomial but are not one.
_BINOMIAL_STOP = {
    "flora", "herbarium", "university", "botanic", "botanical", "garden", "gardens",
    "national", "national", "park", "forest", "reserve", "mount", "river", "province",
    "district", "collected", "specimen", "plants", "north", "south", "east", "west",
}

_PATTERNS = [
    ("coordinates", COORDINATES),
    ("elevation", ELEVATION),
    ("institution", INSTITUTION),
]


def _norm(text: str) -> str:
    return " ".join(text.split()).strip(" ,;:")


# ---- date parsing: resolves a matched date candidate's raw text to an actual
# date, so multiple candidates on one label can be compared and the latest
# picked (not left for the LLM to guess between). Handles the 6 format
# families in DATE_PATTERNS; see resources/categorization_guide/rules/
# collection_date_formats.yaml for the worked examples and ambiguity rules
# this follows (day-first default, two-digit years are 1900s, etc).

_ROMAN_TO_MONTH = {
    "I": 1, "II": 2, "III": 3, "IV": 4, "V": 5, "VI": 6,
    "VII": 7, "VIII": 8, "IX": 9, "X": 10, "XI": 11, "XII": 12,
}
_ROMAN_DATE = re.compile(
    rf"(\d{{1,2}})\s?[./\-]?\s?({_ROMAN_MONTH})\s?[./\-]?\s?(\d{{2,4}})"
)
# Collapses a truncated month word to its 3-letter stem ("novemb." -> "nov")
# so dateutil recognises it.
_MONTH_STEM = re.compile(
    r"\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]{0,6}\.?", re.IGNORECASE
)
# Collapses a day range to its later day ("10-12 June" -> "12 June"): this
# path is only reached for month-name dates, so a hyphen here is always a day
# range, never a y-m-d separator (those are handled by _numeric_date instead).
_DAY_RANGE = re.compile(r"(\d{1,2})\s*[-–]\s*(\d{1,2})")
_ALL_NUMERIC = re.compile(r"^[\d\s.,/\-]+$")


def _full_year(year: int) -> int:
    # These labels run 1800s-2000s; a 2-digit year is always 1900s here.
    return year + 1900 if year < 100 else year


def _safe_date(year: int, month: int, day: int) -> Optional[date]:
    try:
        return date(year, month, day)
    except ValueError:
        return None


def _reduced_iso(resolved: date, precision: str) -> str:
    """Formats a resolved date back down to only the precision the source
    text actually supported - "1985", "1985-06" or the full "1985-06-19" -
    instead of a full date that silently invents a day and/or month."""
    if precision == "year":
        return f"{resolved.year:04d}"
    if precision == "month":
        return f"{resolved.year:04d}-{resolved.month:02d}"
    return resolved.isoformat()


def _numeric_date(text: str) -> Optional[date]:
    """3 numeric groups, e.g. '14.6.66', '2024-05-04', '30,10,69'. Also
    accepts a single bare 4-digit group ("1985") - only ever reached via the
    YEAR_ONLY pattern, since every other DATE_PATTERNS family requires at
    least two separators (so always has 3+ numeric groups) or a roman
    numeral; day/month default to 1 and are discarded again by
    _reduced_iso() once find_dates() sees this came from "year_only"."""
    groups = re.findall(r"\d+", text)
    if len(groups) == 1 and len(groups[0]) == 4:
        return _safe_date(int(groups[0]), 1, 1)
    if len(groups) != 3:
        return None

    a, b, c = groups
    if len(a) == 4:  # year-first, 4-digit: "2024-05-04"
        return _safe_date(int(a), int(b), int(c))
    if len(c) == 4:  # year-last, 4-digit: "4/28/2024", "30/9-1940"
        year, day, month = int(c), int(a), int(b)
        if month > 12:  # "4/28/2024": 28 can't be a month, so it's day-first
            day, month = month, day
        return _safe_date(year, month, day)

    # Both ends are 1-2 digits: default Day.Month.Year (the usual convention
    # here), but if that gives an impossible day, it's Year.Month.Day instead
    # ("95.02.24" only makes sense as 1995-02-24 - day=95 is impossible).
    day, month, year = int(a), int(b), _full_year(int(c))
    if month > 12:
        day, month = month, day
    result = _safe_date(year, month, day)
    if result is not None:
        return result
    return _safe_date(_full_year(int(a)), int(b), int(c))


def parse_date_candidate(text: str) -> Optional[date]:
    """Best-effort parse of one date-pattern match into an actual date, or
    None if it can't be resolved confidently. Never raises."""
    text = text.strip()

    roman = _ROMAN_DATE.fullmatch(text)
    if roman:
        day, roman_month, year = roman.groups()
        return _safe_date(_full_year(int(year)), _ROMAN_TO_MONTH[roman_month], int(day))

    if _ALL_NUMERIC.match(text):
        return _numeric_date(text)

    normalized = _MONTH_STEM.sub(lambda m: m.group(1), text)
    normalized = _DAY_RANGE.sub(r"\2", normalized)

    try:
        parsed = _dtparser.parse(normalized, dayfirst=True, fuzzy=True, default=datetime(1900, 1, 1))
        result = parsed.date()
        if result.year < 100:
            result = result.replace(year=_full_year(result.year))
        return result
    except (ValueError, OverflowError, TypeError):
        return None


def find_dates(text: str) -> list:
    spans = []  # (start, end, pattern label)
    for label, pattern in DATE_PATTERNS:
        spans.extend((m.start(), m.end(), label) for m in pattern.finditer(text))

    # Bare years are checked separately so they can be excluded from
    # anywhere ELEVATION already claimed ("Alt. 1950 m") - YEAR_ONLY's own
    # lookahead only catches the unit sitting directly against the number.
    elevation_spans = [(m.start(), m.end()) for m in ELEVATION.finditer(text)]
    for m in YEAR_ONLY.finditer(text):
        if any(e0 <= m.start() and m.end() <= e1 for e0, e1 in elevation_spans):
            continue
        spans.append((m.start(), m.end(), "year_only"))

    # Keep only spans not contained in a longer one ("June 1985" inside "3 June 1985").
    keep = [
        s for s in spans
        if not any((o[0], o[1]) != (s[0], s[1]) and o[0] <= s[0] and s[1] <= o[1] for o in spans)
    ]

    candidates = []
    label_by_range: dict = {}
    for a, b, label in sorted(set(keep)):
        if (a, b) in label_by_range:
            continue  # another pattern already claimed this exact span
        value = _norm(text[a:b])
        if not value:
            continue
        label_by_range[(a, b)] = label
        candidates.append(Candidate("collection_date", value, a, b))

    # Multiple dates can appear on one label (collection date, determination
    # date, etc). Parse each and lock the latest one so Pass 2 doesn't have to
    # guess between them - candidates that fail to parse are left unlocked,
    # still visible as hints. The locked candidate's `canonical` is set to the
    # parsed date reduced back down to only the precision the label actually
    # showed ("1985", "1985-06" or "1985-06-19"), not a full fabricated date:
    # Pass1Result.locked() already prefers `canonical` (it's the same slot
    # taxonomy-corrected species use), and pass2_llm.py unconditionally
    # promotes a locked value to the final "original" - so this is what the
    # pipeline ends up handing Laravel, which must parse the reduced form the
    # same way (see HerbariumSheetIngestionService::parseDate()) rather than
    # treat it as an ordinary free-text date (resources/categorization_
    # guide/rules/collection_date_formats.yaml's "suggestion" convention).
    parsed = []
    for c in candidates:
        resolved = parse_date_candidate(c.text)
        if resolved is None:
            continue
        precision = _PRECISION_BY_LABEL.get(label_by_range[(c.start, c.end)], "day")
        parsed.append((c, resolved, precision))

    if parsed:
        # A bare year is the weakest signal (format guide: "use it only if
        # nothing better appears") - prefer any day/month-precision match
        # over it even if the bare year is chronologically later.
        strong = [p for p in parsed if p[2] != "year"]
        pool = strong or parsed
        latest_candidate, latest_date, latest_precision = max(pool, key=lambda p: p[1])
        latest_candidate.locked = True
        latest_candidate.canonical = _reduced_iso(latest_date, latest_precision)

    return candidates


def find_candidates(text: str) -> list:
    out = find_dates(text)

    for field, pattern in _PATTERNS:
        for m in pattern.finditer(text):
            value = _norm(m.group(0))
            if value:
                out.append(Candidate(field, value, m.start(), m.end()))

    for m in COLLECTOR.finditer(text):
        out.append(Candidate("collector", _norm(m.group(1)), m.start(1), m.end(1)))

    for m in BINOMIAL.finditer(text):
        genus, epithet = m.group(1), m.group(2)
        if genus.lower() in _BINOMIAL_STOP or epithet in _BINOMIAL_STOP:
            continue
        out.append(Candidate("species", f"{genus} {epithet}", m.start(), m.end()))

    return out
