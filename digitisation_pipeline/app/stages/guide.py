import glob
import os

import yaml

import config

COLLECTION_NAME = "categorization_guide"


class Guide:
    """Field rules and worked examples in a Chroma collection. Optional: returns '' if chromadb is unavailable or empty."""

    def __init__(self, db_dir: str = config.GUIDE_DB_DIR):
        import chromadb
        from chromadb.utils import embedding_functions

        self.client = chromadb.PersistentClient(path=db_dir)
        self.collection = self.client.get_or_create_collection(
            name=COLLECTION_NAME,
            embedding_function=embedding_functions.SentenceTransformerEmbeddingFunction(
                model_name="all-mpnet-base-v2"
            ),
        )

    @staticmethod
    def _load(pattern: str) -> list:
        entries = []
        for p in sorted(glob.glob(pattern)):
            with open(p, "r", encoding="utf-8") as f:
                data = yaml.safe_load(f)
            if isinstance(data, dict) and data.get("id"):
                entries.append(data)
        return entries

    def index(self, guide_dir: str = config.GUIDE_DIR) -> int:
        ids, docs, metas = [], [], []

        for e in self._load(os.path.join(guide_dir, "rules", "*.yaml")):
            ids.append(f"rule::{e['id']}")
            docs.append(
                f"Field: {e.get('field', '')}\nTitle: {e.get('title', '')}\nRule: {e.get('rule', '')}\n"
                f"Good example: {e.get('example_good', '')}\nBad example: {e.get('example_bad', '')}"
            )
            metas.append({"type": "rule", "field": e.get("field", "")})

        for e in self._load(os.path.join(guide_dir, "examples", "*.yaml")):
            fields = "\n".join(f"  {k}: {v}" for k, v in (e.get("correct_fields") or {}).items())
            ids.append(f"example::{e['id']}")
            docs.append(f"OCR text:\n{e.get('ocr_text', '')}\nCorrect fields:\n{fields}")
            metas.append({"type": "example", "field": ""})

        if ids:
            self.collection.upsert(ids=ids, documents=docs, metadatas=metas)
        return len(ids)

    def _query(self, text: str, k: int, kind: str) -> list:
        try:
            res = self.collection.query(query_texts=[text], n_results=k, where={"type": kind})
        except Exception:
            return []
        return res.get("documents", [[]])[0]

    def _rules_for_fields(self, fields: list) -> list:
        if not fields:
            return []
        try:
            res = self.collection.get(
                where={"$and": [{"type": "rule"}, {"field": {"$in": list(fields)}}]}
            )
        except Exception:
            return []
        return res.get("documents", [])

    def retrieve(self, ocr_text: str, k_rules: int = 3, k_examples: int = 2, fields=None) -> str:
        """`fields`: fields Pass 1 found candidates for; their rules are always included."""
        if self.collection.count() == 0:
            return ""
        sections = []
        rules = self._rules_for_fields(fields)
        rules += [r for r in self._query(ocr_text, k_rules, "rule") if r not in rules]
        if rules:
            sections.append("Field rules:\n" + "\n\n".join(rules))
        examples = self._query(ocr_text, k_examples, "example")
        if examples:
            sections.append("Worked examples:\n" + "\n\n".join(examples))
        if not sections:
            return ""
        return (
            "Reference guidance (use to disambiguate field boundaries, do not copy verbatim):\n\n"
            + "\n\n".join(sections)
        )


def load_guide():
    try:
        return Guide()
    except Exception as exc:
        print(f"Guide disabled: {exc}")
        return None
