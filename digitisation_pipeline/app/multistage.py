import time

from stages.guide import load_guide
from stages.pass1_crosscheck import TaxonomyIndex
from stages.pass1_tagger import render_hints, run_pass1
from stages.pass2_llm import run_pass2


class Classifier:
    """OCR text -> Pass 1 (regex + taxonomy cross-check) -> Pass 2 (LLM + guide).

    Same return contract as the old LLMVerifier.categorize(): callers read
    result["fields"] / result["llm_verified"] where they used to read
    categorized["ner_output"] / categorized["llm_verified"].
    """

    def __init__(self, use_taxonomy: bool = True, use_guide: bool = True):
        self.index = None
        if use_taxonomy:
            try:
                self.index = TaxonomyIndex.load()
                print(f"Taxonomy loaded: {len(self.index)} genera")
            except Exception as exc:
                print(f"Taxonomy cross-check disabled: {exc}")

        self.guide = load_guide() if use_guide else None

    def run(self, ocr_text: str) -> dict:
        t0 = time.time()
        pass1 = run_pass1(ocr_text, self.index)
        hints = render_hints(pass1)
        t1 = time.time()

        guidance = ""
        if self.guide is not None:
            try:
                guidance = self.guide.retrieve(
                    ocr_text, fields=sorted({c.field for c in pass1.candidates})
                )
            except Exception as exc:
                print(f"Guide retrieval failed: {exc}")

        pass2 = run_pass2(ocr_text, pass1, hints, guidance)
        t2 = time.time()

        return {
            "fields": pass2["fields"],
            "llm_verified": pass2["llm_verified"],
            "sources": pass2["sources"],
            "trace": {
                "raw_ocr": ocr_text,
                "pass1": pass1.to_dict(),
                "hints": hints,
                "guidance": guidance,
                "prompt": pass2["prompt"],
                "error": pass2["error"],
                "timing": {"pass1": t1 - t0, "pass2": t2 - t1},
            },
        }
