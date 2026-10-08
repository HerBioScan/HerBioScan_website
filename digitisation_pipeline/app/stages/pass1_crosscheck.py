import csv
from typing import Optional

from rapidfuzz import fuzz, process

import config
from .schema import Candidate


class TaxonomyIndex:
    """genus -> set of specific epithets, built from wfo_names (or a CSV export).

    When loaded from Postgres, also carries WFO's accepted/synonym
    relationships (wfo_taxa, wfo_synonyms): a specimen label can carry an
    old/superseded name, and resolve_current_name() follows that name forward
    to whatever WFO currently considers the accepted ("latest") name for the
    same taxon. CSV-sourced indexes have no synonym data, so resolution is a
    no-op there - the input name is returned unchanged.
    """

    def __init__(
        self,
        genus_epithets: dict,
        name_ids: Optional[dict] = None,
        accepted_name_ids: Optional[set] = None,
        synonym_taxon: Optional[dict] = None,
        name_binomial: Optional[dict] = None,
    ):
        self.epithets = {g: sorted(e) for g, e in genus_epithets.items()}
        self.genera = sorted(self.epithets)
        self._genus_lower = {g.lower(): g for g in self.genera}

        # (genus_lower, epithet_lower) -> wfo_names.id, plus the synonym ->
        # accepted-taxon chain needed to resolve a matched name forward.
        self._name_ids = name_ids or {}
        self._accepted_name_ids = accepted_name_ids or set()
        self._synonym_taxon = synonym_taxon or {}
        self._name_binomial = name_binomial or {}

    @classmethod
    def load(cls) -> "TaxonomyIndex":
        if config.TAXONOMY_SOURCE == "csv":
            return cls._from_csv(config.TAXONOMY_CSV)
        return cls._from_postgres(config.PG_DSN)

    @classmethod
    def _from_csv(cls, csv_path: str) -> "TaxonomyIndex":
        data: dict = {}
        with open(csv_path, "r", encoding="utf-8", newline="") as f:
            for row in csv.DictReader(f):
                genus = (row.get("genus") or "").strip()
                epithet = (row.get("specific_epithet") or "").strip()
                if genus and epithet:
                    data.setdefault(genus, set()).add(epithet)
        return cls(data)

    @classmethod
    def _from_postgres(cls, dsn: str) -> "TaxonomyIndex":
        import psycopg  # lazy: only needed when reading the database directly

        data: dict = {}
        name_ids: dict = {}
        name_binomial: dict = {}

        with psycopg.connect(dsn) as conn, conn.cursor() as cur:
            cur.execute(
                "select id::text, genus::text, specific_epithet::text from wfo_names "
                "where genus is not null and specific_epithet is not null"
            )
            for name_id, genus, epithet in cur:
                data.setdefault(genus, set()).add(epithet)
                name_ids.setdefault((genus.lower(), epithet.lower()), name_id)
                name_binomial[name_id] = (genus, epithet)

            cur.execute("select id::text from wfo_taxa")
            accepted_name_ids = {row[0] for row in cur}

            cur.execute("select taxon_id::text, name_id::text from wfo_synonyms")
            synonym_taxon = {name_id: taxon_id for taxon_id, name_id in cur}

        return cls(data, name_ids, accepted_name_ids, synonym_taxon, name_binomial)

    def __len__(self) -> int:
        return len(self.genera)

    def match_genus(self, query: str) -> Optional[tuple]:
        """Returns (canonical_genus, score, 'exact'|'fuzzy') or None."""
        exact = self._genus_lower.get(query.lower())
        if exact:
            return exact, 100.0, "exact"
        hit = process.extractOne(
            query, self.genera, scorer=fuzz.ratio, score_cutoff=config.FUZZY_GENUS_THRESHOLD
        )
        if hit:
            return hit[0], float(hit[1]), "fuzzy"
        return None

    def match_epithet(self, genus: str, query: str) -> Optional[tuple]:
        options = self.epithets.get(genus, [])
        if query.lower() in {e.lower() for e in options}:
            canonical = next(e for e in options if e.lower() == query.lower())
            return canonical, 100.0, "exact"
        hit = process.extractOne(
            query, options, scorer=fuzz.ratio, score_cutoff=config.FUZZY_EPITHET_THRESHOLD
        )
        if hit:
            return hit[0], float(hit[1]), "fuzzy"
        return None

    def resolve_current_name(self, genus: str, epithet: str) -> tuple:
        """
        Follows WFO's synonym -> accepted-taxon chain to the current name for
        a matched (genus, epithet). A label may carry an old/superseded name;
        this returns the name WFO currently accepts for the same taxon.
        Falls back to the input unchanged when the matched name is already
        accepted, or when the chain can't be resolved (CSV-sourced index, or
        a dangling taxon_id left by a genus-scoped WFO import).
        """
        name_id = self._name_ids.get((genus.lower(), epithet.lower()))
        if name_id is None or name_id in self._accepted_name_ids:
            return genus, epithet

        taxon_id = self._synonym_taxon.get(name_id)
        if taxon_id is None or taxon_id not in self._accepted_name_ids:
            return genus, epithet

        return self._name_binomial.get(taxon_id, (genus, epithet))


def crosscheck_species(candidates: list, index: TaxonomyIndex) -> list:
    """
    Cross-checks each binomial candidate against the taxonomy. Exact hits are
    locked; fuzzy hits carry a canonical suggestion; misses are marked 'none'.
    A resolved name is followed to WFO's current accepted name when the
    matched name is a synonym (TaxonomyIndex.resolve_current_name) - a label's
    species candidate may use an old/superseded name, but the canonical value
    downstream wants is whichever name is actually in current use. Also emits
    a genus candidate for every resolved binomial.
    """
    extra = []
    for cand in candidates:
        if cand.field != "species":
            continue

        genus_in, epithet_in = cand.text.split(" ", 1)
        genus_hit = index.match_genus(genus_in)
        if genus_hit is None:
            cand.match = "none"
            continue

        genus, g_score, g_kind = genus_hit
        epithet_hit = index.match_epithet(genus, epithet_in)

        if epithet_hit is None:
            cand.match = "none"
            extra.append(Candidate(
                "genus", genus, cand.start, cand.end, source="table",
                score=g_score, canonical=genus, match=g_kind, locked=g_kind == "exact",
            ))
            continue

        epithet, e_score, e_kind = epithet_hit
        kind = "exact" if g_kind == "exact" and e_kind == "exact" else "fuzzy"
        current_genus, current_epithet = index.resolve_current_name(genus, epithet)
        cand.canonical = f"{current_genus} {current_epithet}"
        cand.match = kind
        cand.source = "table"
        cand.score = min(g_score, e_score)
        cand.locked = kind == "exact"
        extra.append(Candidate(
            "genus", current_genus, cand.start, cand.end, source="table",
            score=g_score, canonical=current_genus, match=g_kind, locked=g_kind == "exact",
        ))

    return candidates + extra
