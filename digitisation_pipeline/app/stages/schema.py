from dataclasses import dataclass, asdict, field
from typing import Optional


@dataclass
class Candidate:
    field: str
    text: str
    start: int = -1
    end: int = -1
    source: str = "regex"          # regex | table
    score: float = 1.0
    canonical: Optional[str] = None  # taxonomy-corrected value, if any
    match: Optional[str] = None      # exact | fuzzy | none (taxonomy cross-check only)
    locked: bool = False             # exact taxonomy hit: LLM may not change it

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass
class Pass1Result:
    candidates: list = field(default_factory=list)

    def by_field(self) -> dict:
        out: dict = {}
        for c in self.candidates:
            out.setdefault(c.field, []).append(c)
        return out

    def _best_locked(self) -> dict:
        # When several candidates lock for the same field (e.g. multiple
        # species names on one label, each an exact taxonomy match), compare
        # them deliberately and keep the highest-scoring one instead of
        # whichever happened to be found last.
        best: dict = {}
        for c in self.candidates:
            if not c.locked:
                continue
            current = best.get(c.field)
            if current is None or c.score > current.score:
                best[c.field] = c
        return best

    def locked(self) -> dict:
        return {field: c.canonical or c.text for field, c in self._best_locked().items()}

    def locked_sources(self) -> dict:
        """field -> the winning locked candidate's source ('table' for a
        taxonomy match, 'regex' for e.g. the latest-of-multiple-dates pick)."""
        return {field: c.source for field, c in self._best_locked().items()}

    def to_dict(self) -> dict:
        return {"candidates": [c.to_dict() for c in self.candidates]}
