import os
import glob
import yaml
import chromadb
from chromadb.utils import embedding_functions

APP_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_DB_PATH = os.path.join(APP_DIR, "categorization_guide_db")
DEFAULT_GUIDE_DIR = os.path.join(os.path.dirname(APP_DIR), "resources", "categorization_guide")
COLLECTION_NAME = "categorization_guide"


class CategorizationGuide:
    """
    Retrieval-augmented guide for LLM field extraction: field-boundary rules
    and worked examples, kept in a Chroma collection separate from the
    taxonomy crosscheck collection used by LLMVerifier.
    """

    def __init__(self, db_path: str = DEFAULT_DB_PATH):
        self.client = chromadb.PersistentClient(path=db_path)
        embedding_function = embedding_functions.SentenceTransformerEmbeddingFunction(
            model_name="all-mpnet-base-v2"
        )
        self.collection = self.client.get_or_create_collection(
            name=COLLECTION_NAME,
            embedding_function=embedding_function,
        )

    # =============================
    # INDEXING
    # =============================
    @staticmethod
    def _load_yaml_files(pattern: str) -> list[dict]:
        entries = []
        for path in sorted(glob.glob(pattern)):
            with open(path, "r", encoding="utf-8") as f:
                data = yaml.safe_load(f)
            if isinstance(data, dict) and data.get("id"):
                entries.append(data)
        return entries

    @staticmethod
    def _rule_document(entry: dict) -> str:
        return (
            f"Field: {entry.get('field', '')}\n"
            f"Title: {entry.get('title', '')}\n"
            f"Rule: {entry.get('rule', '')}\n"
            f"Good example: {entry.get('example_good', '')}\n"
            f"Bad example: {entry.get('example_bad', '')}"
        )

    @staticmethod
    def _example_document(entry: dict) -> str:
        correct_fields = entry.get("correct_fields", {}) or {}
        fields_text = "\n".join(f"  {k}: {v}" for k, v in correct_fields.items())
        return (
            f"OCR text:\n{entry.get('ocr_text', '')}\n"
            f"Correct fields:\n{fields_text}"
        )

    def index(self, guide_dir: str = DEFAULT_GUIDE_DIR) -> int:
        """
        (Re)indexes all rule/example YAML files under guide_dir into the
        collection. Safe to re-run — upserts by id, so edited files replace
        their previous version instead of duplicating.
        """
        rules = self._load_yaml_files(os.path.join(guide_dir, "rules", "*.yaml"))
        examples = self._load_yaml_files(os.path.join(guide_dir, "examples", "*.yaml"))

        ids, documents, metadatas = [], [], []

        for entry in rules:
            ids.append(f"rule::{entry['id']}")
            documents.append(self._rule_document(entry))
            metadatas.append({"type": "rule", "field": entry.get("field", "")})

        for entry in examples:
            ids.append(f"example::{entry['id']}")
            documents.append(self._example_document(entry))
            metadatas.append({"type": "example", "field": ""})

        if ids:
            self.collection.upsert(ids=ids, documents=documents, metadatas=metadatas)

        return len(ids)

    # =============================
    # RETRIEVAL
    # =============================
    def retrieve(self, ocr_text: str, k_rules: int = 3, k_examples: int = 2) -> str:
        """
        Returns a compact "Reference guidance" text block for prompt injection,
        or "" if the guide has no content yet (no-op, not an error).
        """
        if self.collection.count() == 0:
            return ""

        sections = []

        rule_docs = self._query(ocr_text, k_rules, where={"type": "rule"})
        if rule_docs:
            sections.append("Field rules:\n" + "\n\n".join(rule_docs))

        example_docs = self._query(ocr_text, k_examples, where={"type": "example"})
        if example_docs:
            sections.append("Worked examples:\n" + "\n\n".join(example_docs))

        if not sections:
            return ""

        return "Reference guidance (use to disambiguate field boundaries, do not copy verbatim):\n\n" + "\n\n".join(sections)

    def _query(self, ocr_text: str, k: int, where: dict) -> list[str]:
        if k <= 0:
            return []

        try:
            results = self.collection.query(
                query_texts=[ocr_text],
                n_results=k,
                where=where,
            )
        except Exception:
            return []

        return results.get("documents", [[]])[0]
