# Session summary: GLM pipeline, LLM model change, NER → RAG-guided categorization

## 1. Standalone GLM-OCR pipeline

> **Update:** GLM-OCR is now the sole OCR engine and is merged into `app.py` on :8002. `glm_app.py`, `qwen_app.py`, `qwen_pipeline.py`, Tesseract (`ocr_engine.py`), NER and `llm_check.py` were removed, and Laravel no longer sends `ocr_engine`/`fallback_policy`. The text below is kept as historical context.

Added a third OCR pipeline alongside Tesseract (`app.py`) and Qwen (`qwen_app.py`), following the Qwen service's architecture. Scoped as **standalone only** — not wired into `app.py`'s engine selector or the Laravel frontend.

- **`app/glm_pipeline.py`** — textbox-only YOLO detection (`conf >= 0.7`, `cls == 0`, no line detection), regions sorted into reading order, then zero-gap vertical concat (crops stacked flush with matched widths — GLM treats whitespace as end-of-document), then GLM-OCR inference via `apply_chat_template` + `generate`. Logic ported from the user-supplied `glm3.py` reference script.
- **`app/glm_app.py`** — FastAPI service exposing `POST /glm-ocr`, mirrors `qwen_app.py`'s structure (env loading, `GLM_DEVICE_MODE`/`GLM_GPU_INDEX`, threaded inference via `run_in_executor`). Loads YOLO + GLM-OCR (4-bit quantized via `BitsAndBytesConfig`) once at startup via FastAPI `lifespan`.
- Added `bitsandbytes==0.48.2` to `requirements.txt` (needed for 4-bit quantized load, wasn't previously a dependency).
- Added `GLM_DEVICE_MODE=gpu` / `GLM_GPU_INDEX=0` to `.env.example`.
- Run standalone: `python -m uvicorn glm_app:app --reload --host 0.0.0.0 --port 8004` (port 8002=Tesseract, 8003=Qwen already in use).

## 2. LLM verification model

Started on `llama3:8b` (hardcoded default, no explicit env var previously set). Explored lighter alternatives for the Ollama-served verification step in `llm_check.py`.

- Added explicit `LLM_URL` / `LLM_MODEL` / `LLM_TIMEOUT_SECONDS` to `.env` and `.env.example` (previously relied on `app.py`'s hardcoded fallback).
- Directly tested `qwen2.5:3b` vs `llama3:8b` against `llm_check.py`'s existing `verify()` prompt/schema with identical input: `llama3:8b` returned 9/11 `field_validation` fields cleanly; `qwen2.5:3b` returned only 6/11 and nested `genus`/`family` incorrectly inside the `species` entry — confirmed empirically that smaller models risk schema drift on this task.
- Landed on **`qwen2.5:7b-instruct`** as the final model (see §3 — scope grew from "verify pre-extracted candidates" to "extract from scratch", which is harder, so the lighter 3b model was dropped in favor of 7b). Pulled via `ollama pull qwen2.5:7b-instruct` (4.7GB).

## 3. Dropped NER, replaced with RAG-guided single-pass LLM extraction

**Why:** the DistilBERT NER model (`ner_engine.py`) was trained on ~40k synthetic-only sentences (domain gap vs. real noisy OCR text) and the user judged the training set itself too thin to fix by generating more synthetic data. It also only tagged 6 entity types (`GENUS`, `SPECIES`, `FAMILY`, `COLLECTOR`, `LOCATION`, `COUNTRY`) against the pipeline's 11-field schema — the LLM verifier was already silently doing extraction for the other 6 fields. Decision: drop NER, let one LLM call do extraction + categorization + verification directly from raw OCR text, guided by a new retrieval-augmented "categorization guide."

**Explicitly left untouched:** the existing taxonomy crosscheck RAG in `llm_check.py` (`gbif_vector_db`, `retrieve_context()`, `retrieve_per_field()`) — the user reported it already causes heavy hallucination and did not want it reused or modified. The new guide is a fully separate Chroma collection and code path.

### Darwin Core field mapping (given to the user to source rule content from)

| Pipeline field | Darwin Core term(s) |
|---|---|
| species | `dwc:scientificName`, `dwc:specificEpithet` |
| genus | `dwc:genus` |
| family | `dwc:family` |
| country | `dwc:country`, `dwc:countryCode` |
| region | `dwc:stateProvince` (or `dwc:county`) |
| locality | `dwc:locality` |
| elevation | `dwc:verbatimElevation`, `dwc:minimumElevationInMeters` |
| coordinates | `dwc:verbatimCoordinates`, `dwc:decimalLatitude`/`dwc:decimalLongitude` |
| institution | `dwc:institutionCode`, `dwc:institutionID` |
| collector | `dwc:recordedBy` |
| collection_date | `dwc:eventDate`, `dwc:verbatimEventDate` |

### New files

- **`resources/categorization_guide/rules/locality_vs_region.yaml`** — seed rule card (field definition + boundary disambiguation + good/bad examples). User will author the rest from Darwin Core + other sources, following this format.
- **`resources/categorization_guide/examples/ex_001.yaml`** — seed worked example (real-shaped OCR text → correct field values).
- **`app/categorization_guide.py`** — `CategorizationGuide` class: separate Chroma `PersistentClient` at `app/categorization_guide_db` (collection `categorization_guide`, distinct from `gbif_vector_db`), same `SentenceTransformerEmbeddingFunction("all-mpnet-base-v2")` pattern as the existing taxonomy RAG. `index()` ingests YAML files from `rules/` and `examples/`; `retrieve(ocr_text, k_rules=3, k_examples=2)` runs two filtered queries (by `type` metadata) so results are always a guaranteed mix, not whichever type ranks highest — returns `""` (no-op, not an error) if the collection is empty.
- **`app/build_guide_index.py`** — standalone script to (re)build the index; re-run after adding/editing guide YAML files.

### Modified files

- **`app/llm_check.py`** — added `categorize(ocr_text) -> dict` to `LLMVerifier` (new method; `verify()` and the taxonomy RAG methods are untouched). Prompt = tightened 11-field schema instructions (explicit "include all 11 fields even if empty, don't nest fields") + `CategorizationGuide.retrieve()` output + raw OCR text — no taxonomy RAG content mixed in. After parsing, **backfills** any missing/malformed `field_validation` keys to guarantee the full 11-key shape regardless of model compliance (the concrete fix for the qwen2.5:3b schema-drift failure). Derives a flat `ner_output` dict (kept for backward compatibility with downstream code) from `field_validation[field]["original"]` rather than asking the model to emit two redundant structures.
- **`app/app.py`** — `HerbariumOrchestrator` no longer instantiates `NEREngine`; removed `_resolve_ner_model_source()`, `ner_model_path`/`taxonomy_path` plumbing, and the `NER_MODEL_PATH`/`NER_MODEL_ID` env resolution (all dead once nothing calls it). `process_images()` now calls `self.verifier.categorize(ocr_text)` in place of the old `ner_engine.run()` + `verifier.verify()` two-step. Return/save shape (`{ocr_text, ner_output, llm_verified}`) is unchanged, so nothing downstream (FastAPI response contract, Laravel) needed to change. `ner_engine.py` itself is left in the repo, just no longer called.
- **`.env` / `.env.example`** — `LLM_MODEL` set to `qwen2.5:7b-instruct`.

### Verification performed this session

- Compile-checked all new/edited Python files.
- Ran `build_guide_index.py` — indexed 2 seed entries successfully.
- Ran `CategorizationGuide.retrieve()` against an empty guide directory — confirmed it returns `""` gracefully without crashing (guide content grows incrementally, must not be required).
- Ran `LLMVerifier.categorize()` directly against real noisy Tesseract OCR text pulled from an existing `results/*/_result.json` (a badly garbled "FLORA OF BURMA" label) using `qwen2.5:7b-instruct`: all 11 `field_validation` keys present and well-formed, no nesting errors, and — notably — the model correctly declined to guess `species`/`genus` from illegible text rather than hallucinating (the old NER pipeline had guessed `genus: "Ditlercrarfud"`, garbage, on this same image).

### Not yet done

- Full end-to-end test of `HerbariumOrchestrator.process_images()` on a real image file (via `run_local_test` in `app.py`'s `__main__`) — was locating a test image (`images/melu_handwritten_0.jpg`) when this session's work was paused. Worth running before considering this fully verified.
- The categorization guide content itself is minimal (1 rule + 1 example) — the user is sourcing the full rule set from Darwin Core and other references themselves.
