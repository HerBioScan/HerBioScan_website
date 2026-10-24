from typing import Optional

from .pass1_crosscheck import TaxonomyIndex, crosscheck_species
from .pass1_regex import find_candidates
from .schema import Pass1Result


def run_pass1(ocr_text: str, index: Optional[TaxonomyIndex] = None) -> Pass1Result:
    candidates = find_candidates(ocr_text)
    if index is not None:
        candidates = crosscheck_species(candidates, index)
    return Pass1Result(candidates)


def render_hints(result: Pass1Result) -> str:
    """Compact 'Candidates' block for the Pass 2 prompt."""
    if not result.candidates:
        return ""

    lines = []
    for field, cands in result.by_field().items():
        for c in cands:
            if c.locked and c.field == "collection_date":
                # canonical is also set here now (the parsed ISO date, see
                # find_dates()) but that's not a taxonomy match - check field
                # first so this doesn't fall into the taxonomy branch below.
                note = "CONFIRMED - the latest of multiple dates found on this label (do not change)"
            elif c.locked and c.canonical:
                note = f"CONFIRMED in taxonomy as '{c.canonical}' (do not change)"
            elif c.match == "fuzzy":
                note = f"close taxonomy match '{c.canonical}' (score {c.score:.0f}); use it only if the OCR text supports it"
            elif c.match == "none":
                note = "not found in taxonomy (may be an OCR error or a non-listed taxon)"
            else:
                note = "pattern match"
            lines.append(f"- {field}: '{c.text}' [{note}]")

    return (
        "Pre-detected candidates (automatic hints, may be wrong or incomplete; "
        "verify each against the OCR text):\n" + "\n".join(lines)
    )
