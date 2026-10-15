import config
from .llm_client import call_ollama
from .schema import Pass1Result

_SCHEMA = ",\n".join(
    f'"{f}": {{"correct": true/false, "original": "", "suggestion": ""}}' for f in config.FIELDS
)

# Everything above the "{dynamic}" marker is identical on every call (same text,
# same token sequence), which lets Ollama's prefix cache reuse it instead of
# reprocessing it per request. Only guidance/hints/OCR (appended after) vary.
_STATIC_PREFIX = f"""You are a botanist extracting structured data from raw OCR text of a herbarium label.
The OCR text may contain recognition errors; use context and domain knowledge to compensate.

For EACH of these {len(config.FIELDS)} fields ({", ".join(config.FIELDS)}), include it as a top-level key in
field_validation, even if absent from the text (then use correct=false, original="", suggestion="").
"original" is the value as it appears in the text; "suggestion" is a corrected value only if needed.

RULES:
- Do NOT invent information not present in the OCR text.
- Do NOT nest one field's data inside another field's entry.
- Candidates marked CONFIRMED must be kept as given.
- Coordinates must contain degrees. Elevation must contain "m" or "meters". Species must be a botanical binomial.
- Vernacular_name is the common/local name (e.g. "sea hibiscus"), never the Latin binomial - do not duplicate the species value into it.

Return JSON ONLY in this format:
{{
"field_validation": {{
{_SCHEMA}
}},
"confidence": 0-1
}}
"""


def build_prompt(ocr_text: str, hints: str, guidance: str) -> str:
    ocr = ocr_text if len(ocr_text) <= 6000 else ocr_text[:6000] + "\n...[truncated]"
    dynamic = "\n\n".join(b for b in (guidance, hints) if b)
    return f"{_STATIC_PREFIX}\n{dynamic}\n\nOCR text:\n{ocr}\n"


def _backfill(field_validation) -> dict:
    fv = dict(field_validation) if isinstance(field_validation, dict) else {}
    for f in config.FIELDS:
        entry = fv.get(f)
        if not isinstance(entry, dict) or "original" not in entry:
            fv[f] = {"correct": False, "original": "", "suggestion": ""}
    return fv


def run_pass2(ocr_text: str, pass1: Pass1Result, hints: str, guidance: str) -> dict:
    prompt = build_prompt(ocr_text, hints, guidance)
    result, error = call_ollama(config.LLM_MODEL, prompt, config.LLM_TIMEOUT_SECONDS)

    fv = _backfill(result.get("field_validation"))

    # Locked hits (exact taxonomy match, or the latest of multiple dates)
    # override whatever the LLM said.
    locked = pass1.locked()
    locked_sources = pass1.locked_sources()
    for f, value in locked.items():
        fv[f] = {"correct": True, "original": value, "suggestion": ""}

    regex_values = {c.field: c.text for c in pass1.candidates if c.source == "regex"}
    sources = {}
    for f, entry in fv.items():
        value = entry.get("suggestion") or entry.get("original") or ""
        if not value:
            sources[f] = "none"
        elif f in locked:
            sources[f] = locked_sources.get(f, "table")
        elif entry.get("original") and entry["original"] == regex_values.get(f):
            sources[f] = "regex"
        else:
            sources[f] = "llm"

    try:
        confidence = max(0.0, min(float(result.get("confidence", 0)), 1.0))
    except (TypeError, ValueError):
        confidence = 0.0

    return {
        "fields": {f: e.get("original", "") for f, e in fv.items()},
        "llm_verified": {"field_validation": fv, "confidence": confidence},
        "sources": sources,
        "error": error,
        "prompt": prompt,
    }
