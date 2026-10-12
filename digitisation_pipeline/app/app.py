import os
import json
import re
from pathlib import Path
from uuid import uuid4
from typing import Any, Optional

import requests
from dotenv import load_dotenv

load_dotenv(Path(__file__).parent.parent / ".env")
from fastapi import FastAPI, UploadFile, File, Form, BackgroundTasks, HTTPException

try:
    from .ocr_engine import OCREngine
    from .llm_check import LLMVerifier
    from .multistage import Classifier
except ImportError:
    # Allow running from inside the app directory (legacy local workflow).
    from ocr_engine import OCREngine
    from llm_check import LLMVerifier
    from multistage import Classifier

class HerbariumOrchestrator:
    """
    Orchestrates the herbarium OCR -> LLM categorization pipeline.
    """

    def __init__(self, llm_verifier: LLMVerifier, ocr_debug=True):
        # Instantiate OCR engine once. Tesseract-only: GLM/Qwen requests never
        # touch self.ocr_engine, so a missing pytesseract/model file here must
        # not take down the whole gateway - only the tesseract engine itself.
        self.ocr_engine = None
        self._ocr_engine_error = None
        try:
            self.ocr_engine = OCREngine(debug=ocr_debug)
        except Exception as exc:
            self._ocr_engine_error = str(exc)
            print(f"Tesseract OCR engine disabled: {exc} (GLM/Qwen engines are unaffected)")

        # LLM verifier (extraction + categorization + verification, RAG-guided)
        self.verifier = llm_verifier

        # Results folder
        self.results_root = "../results"
        os.makedirs(self.results_root, exist_ok=True)

    def process_images(self, image_paths):

        all_results = []

        for img_path in image_paths:

            print("\n==============================")
            print(f"Processing image: {img_path}")
            print("==============================")

            base_name = os.path.splitext(os.path.basename(img_path))[0]

            img_result_dir = os.path.join(self.results_root, base_name)
            os.makedirs(img_result_dir, exist_ok=True)

            #  OCR
            if self.ocr_engine is None:
                raise RuntimeError(
                    f"Tesseract OCR engine is unavailable: {self._ocr_engine_error}"
                )
            ocr_results = self.ocr_engine.run([img_path])
            ocr_text = ocr_results[0]["text"] if ocr_results else ""
            print(f"OCR text extracted ({len(ocr_text)} chars)")

            #  Multistage classification (Pass 1 regex/taxonomy + Pass 2 guided LLM)
            print("Starting multistage classification...")
            result = classifier.run(ocr_text)
            ner_result = result["fields"]
            verified_result = result["llm_verified"]
            print(f"LLM verified output: {verified_result}")

            # Save JSON
            out_path = os.path.join(img_result_dir, f"{base_name}_result.json")

            with open(out_path, "w", encoding="utf-8") as f:
                json.dump({
                    "ocr_text": ocr_text,
                    "ner_output": ner_result,
                    "llm_verified": verified_result
                }, f, indent=2)

            all_results.append({
                "image": img_path,
                "ocr_text": ocr_text,
                "ner_output": ner_result,
                "llm_verified": verified_result
            })

        return all_results


# ==============================
# FASTAPI SERVER
# ==============================

app = FastAPI()

APP_DIR = os.path.dirname(os.path.abspath(__file__))
PIPELINE_ROOT = os.path.dirname(APP_DIR)
PROJECT_ROOT = os.path.dirname(PIPELINE_ROOT)


def _load_local_env() -> None:
    env_candidates = [
        os.path.join(PIPELINE_ROOT, ".env"),
        os.path.join(os.getcwd(), ".env"),
    ]

    for env_path in env_candidates:
        if not os.path.exists(env_path):
            continue

        with open(env_path, "r", encoding="utf-8") as stream:
            for raw_line in stream:
                line = raw_line.strip()
                if line == "" or line.startswith("#") or "=" not in line:
                    continue

                if line.startswith("export "):
                    line = line[len("export "):].strip()

                key, value = line.split("=", 1)
                key = key.strip()
                value = value.strip()

                if key == "":
                    continue

                if len(value) >= 2 and value[0] == value[-1] and value[0] in {'"', "'"}:
                    value = value[1:-1]

                os.environ.setdefault(key, value)

        break


def _env_int(name: str, default: int, aliases: Optional[list[str]] = None) -> int:
    for candidate in [name] + (aliases or []):
        raw = os.getenv(candidate)
        if raw is None or raw.strip() == "":
            continue

        try:
            return int(float(raw))
        except (TypeError, ValueError):
            print(f"Invalid integer for {candidate}: {raw!r}. Falling back to default {default}.")

    return default


_load_local_env()

# Initialise pipeline ONCE
llm = LLMVerifier(
    ollama_url=os.getenv("LLM_URL", "http://localhost:11434/api/generate"),
    model_name=os.getenv("LLM_MODEL", "llama3:8b"),
    timeout_seconds=int(os.getenv("LLM_TIMEOUT_SECONDS", "180")),
)

classifier = Classifier()

orchestrator = HerbariumOrchestrator(
    llm,
    ocr_debug=True
)

UPLOAD_DIR = os.path.join(PROJECT_ROOT, "herbarium_digitisation", "uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)

OCR_CALLBACK_BASE_URL = os.getenv("OCR_CALLBACK_URL")
OCR_CALLBACK_TOKEN = os.getenv("OCR_CALLBACK_TOKEN", "")
OCR_CALLBACK_TIMEOUT = _env_int("OCR_CALLBACK_TIMEOUT", 20, aliases=["OCR_CALLBACK_TIMEOUT_SECONDS"])

OCR_DEFAULT_ENGINE = os.getenv("OCR_DEFAULT_ENGINE", "tesseract")
OCR_FALLBACK_POLICY = os.getenv("OCR_FALLBACK_POLICY", "none")
QWEN_SERVICE_URL = os.getenv("QWEN_SERVICE_URL", "http://127.0.0.1:8003")
QWEN_REQUEST_TIMEOUT = _env_int("QWEN_REQUEST_TIMEOUT", 180)
GLM_SERVICE_URL = os.getenv("GLM_SERVICE_URL", "http://127.0.0.1:8004")
GLM_REQUEST_TIMEOUT = _env_int("GLM_REQUEST_TIMEOUT", 180)

SUPPORTED_OCR_ENGINES = {"tesseract", "qwen", "glm"}
SUPPORTED_FALLBACK_POLICIES = {"none", "per_image"}


def _normalize_engine(raw_engine: Optional[str]) -> str:
    value = (raw_engine or "").strip().lower()
    if value in SUPPORTED_OCR_ENGINES:
        return value

    fallback = (OCR_DEFAULT_ENGINE or "tesseract").strip().lower()
    return fallback if fallback in SUPPORTED_OCR_ENGINES else "tesseract"


def _normalize_fallback_policy(raw_policy: Optional[str]) -> str:
    value = (raw_policy or "").strip().lower()
    if value in SUPPORTED_FALLBACK_POLICIES:
        return value

    fallback = (OCR_FALLBACK_POLICY or "none").strip().lower()
    return fallback if fallback in SUPPORTED_FALLBACK_POLICIES else "none"


def _normalize_callback_base_url(raw_url: Optional[str]) -> Optional[str]:
    value = (raw_url or "").strip()
    if value == "":
        return None

    lowered = value.lower()
    if not lowered.startswith("http://") and not lowered.startswith("https://"):
        raise HTTPException(status_code=422, detail="callback_base_url must start with http:// or https://")

    return value.rstrip("/")


def _extract_json_object(raw_text: str) -> dict[str, Any]:
    if raw_text.strip() == "":
        return {}

    try:
        parsed = json.loads(raw_text)
        return parsed if isinstance(parsed, dict) else {}
    except json.JSONDecodeError:
        pass

    start = raw_text.find("{")
    end = raw_text.rfind("}")

    print("\n[DEBUG] EXTRACTED JSON CANDIDATE:")
    print(raw_text[start:end + 1])
    if start == -1 or end == -1 or end <= start:
        return {}

    try:
        parsed = json.loads(raw_text[start:end + 1])
        return parsed if isinstance(parsed, dict) else {}
    except json.JSONDecodeError:
        return {}


def _normalize_llm_verified(raw_verified: Any) -> dict[str, Any]:
    """
    Produce a clean, standardised llm_verified payload used by both pipelines:
        { "field_validation": {...}, "confidence": 0.0–1.0 }

    Strips any extra keys (qwen_metrics, engine_fallback, raw_output, etc.) so the
    frontend always receives a consistent structure and never mis-parses stray fields
    as botanical data.
    """
    if not isinstance(raw_verified, dict):
        return {"field_validation": {}, "confidence": 0.0}

    field_validation = raw_verified.get("field_validation")
    if not isinstance(field_validation, dict):
        field_validation = {}

    confidence_raw = raw_verified.get("confidence", 0)
    try:
        confidence = float(confidence_raw)
    except (TypeError, ValueError):
        confidence = 0.0

    return {
        "field_validation": field_validation,
        "confidence": max(0.0, min(confidence, 1.0)),
    }


CORRECTED_TEXT_FIELDS = [
    "genus", "species", "family", "vernacular_name", "collector", "collection_date",
    "institution", "country", "region", "locality", "elevation", "coordinates",
]


def _build_llm_corrected_text(llm_verified: dict, ner_output: dict) -> str:
    fv = llm_verified.get("field_validation", {})
    lines = []
    for field in CORRECTED_TEXT_FIELDS:
        entry = fv.get(field)
        if isinstance(entry, dict):
            if not entry.get("correct", True) and entry.get("suggestion"):
                value = entry["suggestion"]
            else:
                value = entry.get("original", "") or ner_output.get(field, "")
        else:
            value = ner_output.get(field, "")
        if value:
            lines.append(f"{field}: {value}")
    if lines:
        confidence = llm_verified.get("confidence", 0.0)
        lines.append(f"confidence: {confidence:.2f}")
    return "\n".join(lines)


def _normalize_ocr_key(value: str) -> str:
    return re.sub(r"_+", "_", re.sub(r"[^a-z0-9_]", "", re.sub(r"[\s-]+", "_", value.lower()))).strip("_")


QWEN_FIELD_KEYS = {
    "species",
    "genus",
    "family",
    "country",
    "region",
    "locality",
    "elevation",
    "coordinates",
    "institution",
    "collector",
    "collection_date",
}

QWEN_FIELD_KEYS_NORMALIZED = {_normalize_ocr_key(key) for key in QWEN_FIELD_KEYS}


def _extract_field_validation_payload(parsed: dict[str, Any]) -> dict[str, Any]:
    field_validation = parsed.get("field_validation")

    if isinstance(field_validation, str):
        field_validation = _extract_json_object(field_validation)

    if isinstance(field_validation, dict):
        return field_validation

    candidates: dict[str, Any] = {}
    for key, value in parsed.items():
        if not isinstance(key, str):
            continue

        if _normalize_ocr_key(key) in QWEN_FIELD_KEYS_NORMALIZED:
            candidates[key] = value

    return candidates


def _parse_qwen_output(raw_result: str) -> dict[str, Any]:
    """
    Parse the raw Qwen model output string into a llm_verified dict.
    Qwen is prompted to return JSON directly, so raw_result IS the field_validation
    JSON — there is no separate raw OCR text.
    """
    parsed = _extract_json_object(raw_result)
    if not isinstance(parsed, dict) or parsed == {}:
        return _normalize_llm_verified({})

    field_validation = _extract_field_validation_payload(parsed)
    confidence = parsed.get("confidence", 0)

    return _normalize_llm_verified({
        "field_validation": field_validation,
        "confidence": confidence,
    })


def _callback_payload(job_id: str, payload: dict[str, Any], callback_base_url: Optional[str] = None) -> None:
    resolved_base_url = (callback_base_url or OCR_CALLBACK_BASE_URL).rstrip('/')
    callback_url = f"{resolved_base_url}/{job_id}/status"

    headers = {"Authorization": f"Bearer {OCR_CALLBACK_TOKEN}"}
    try:
        requests.post(callback_url, json=payload, headers=headers, timeout=OCR_CALLBACK_TIMEOUT)
    except Exception as exc:
        print(f"OCR callback failed for job {job_id}: {exc}")


def _save_upload(filename: str, content: bytes, job_id: str) -> str:
    safe_filename = Path(filename or "upload").name
    safe_name = f"{job_id}_{uuid4().hex}_{safe_filename}"
    path = os.path.join(UPLOAD_DIR, safe_name)

    if os.path.commonpath([UPLOAD_DIR, os.path.abspath(path)]) != UPLOAD_DIR:
        raise ValueError(f"Rejected upload path outside upload directory: {path}")

    with open(path, "wb") as f:
        f.write(content)

    return path


def _run_tesseract_image(absolute_path: str) -> dict[str, Any]:
    raw_results = orchestrator.process_images([absolute_path])

    if not raw_results:
        raise RuntimeError("Tesseract pipeline returned no result.")

    result = raw_results[0]
    if not isinstance(result, dict):
        raise RuntimeError("Tesseract pipeline returned invalid result payload.")

    return result


def _run_qwen_image(absolute_path: str, filename: str) -> dict[str, Any]:
    endpoint = f"{QWEN_SERVICE_URL.rstrip('/')}/qwen-ocr"

    with open(absolute_path, "rb") as stream:
        response = requests.post(
            endpoint,
            files={
                "file": (
                    filename or os.path.basename(absolute_path),
                    stream,
                    "application/octet-stream",
                ),
            },
            timeout=QWEN_REQUEST_TIMEOUT,
        )

    if not response.ok:
        raise RuntimeError(f"Qwen service returned {response.status_code}: {response.text}")

    try:
        payload = response.json()
    except ValueError as exc:
        raise RuntimeError("Qwen service returned invalid JSON payload.") from exc

    raw_result = payload.get("result", "") if isinstance(payload, dict) else ""
    print("\n[DEBUG] FULL QWEN RESPONSE:")
    print(json.dumps(payload, indent=2)[:2000])

    if isinstance(raw_result, (dict, list)):
        raw_result = json.dumps(raw_result)
    elif not isinstance(raw_result, str):
        raw_result = str(raw_result)

    if raw_result.strip() == "":
        raise RuntimeError("Qwen service returned empty OCR result.")

    parsed_qwen = _extract_json_object(raw_result)
    raw_text_lines = parsed_qwen.get("raw_text", [])
    if isinstance(raw_text_lines, list):
        ocr_text = "\n".join(str(line) for line in raw_text_lines if line)
    elif isinstance(raw_text_lines, str):
        trimmed = raw_text_lines.strip()
        if trimmed.startswith("[") and trimmed.endswith("]"):
            try:
                parsed_lines = json.loads(trimmed)
            except json.JSONDecodeError:
                parsed_lines = None

            if isinstance(parsed_lines, list):
                ocr_text = "\n".join(str(line) for line in parsed_lines if line)
            else:
                ocr_text = raw_text_lines
        else:
            ocr_text = raw_text_lines
    else:
        ocr_text = ""

    if ocr_text.strip() == "":
        # Fallback for malformed Qwen JSON: keep the raw payload to aid debugging.
        ocr_text = raw_result.strip()

    return {
        "ocr_text": ocr_text,
        "llm_verified": _parse_qwen_output(raw_result),
    }


def _run_glm_image(absolute_path: str, filename: str) -> dict[str, Any]:
    endpoint = f"{GLM_SERVICE_URL.rstrip('/')}/glm-ocr"

    with open(absolute_path, "rb") as stream:
        response = requests.post(
            endpoint,
            files={
                "file": (
                    filename or os.path.basename(absolute_path),
                    stream,
                    "application/octet-stream",
                ),
            },
            timeout=GLM_REQUEST_TIMEOUT,
        )

    if not response.ok:
        raise RuntimeError(f"GLM service returned {response.status_code}: {response.text}")

    try:
        payload = response.json()
    except ValueError as exc:
        raise RuntimeError("GLM service returned invalid JSON payload.") from exc

    ocr_text = payload.get("result", "") if isinstance(payload, dict) else ""
    if not isinstance(ocr_text, str):
        ocr_text = str(ocr_text)

    if ocr_text.strip() == "":
        raise RuntimeError("GLM service returned empty OCR result.")

    # Unlike Qwen (prompted to return the field_validation JSON directly), GLM-OCR
    # returns raw label text like Tesseract does — route it through the same
    # multistage classifier (Pass 1 regex/taxonomy + Pass 2 guided LLM) to get
    # ner_output/llm_verified.
    result = classifier.run(ocr_text)

    return {
        "ocr_text": ocr_text,
        "ner_output": result["fields"],
        "llm_verified": result["llm_verified"],
    }


def _run_batch(
    job_id: str,
    image_entries: list[dict[str, str]],
    requested_engine: str,
    fallback_policy: str,
    callback_base_url: Optional[str],
) -> None:
    selected_engine = _normalize_engine(requested_engine)
    selected_fallback_policy = _normalize_fallback_policy(fallback_policy)

    _callback_payload(job_id, {
        "status": "running",
        "progress_step": "ocr_running",
    }, callback_base_url)

    try:
        images_payload = []
        errors = []

        for entry in image_entries:
            result: dict[str, Any]
            engine_used = selected_engine

            try:
                if selected_engine == "qwen":
                    try:
                        result = _run_qwen_image(entry["absolute_path"], entry["original_filename"])
                    except Exception as qwen_error:
                        if selected_fallback_policy != "per_image":
                            raise RuntimeError(
                                f"Qwen OCR failed for '{entry['original_filename']}': {qwen_error}"
                            ) from qwen_error

                        result = _run_tesseract_image(entry["absolute_path"])
                        engine_used = "tesseract"
                        print(f"Qwen→Tesseract fallback for '{entry['original_filename']}': {qwen_error}")
                elif selected_engine == "glm":
                    try:
                        result = _run_glm_image(entry["absolute_path"], entry["original_filename"])
                    except Exception as glm_error:
                        if selected_fallback_policy != "per_image":
                            raise RuntimeError(
                                f"GLM OCR failed for '{entry['original_filename']}': {glm_error}"
                            ) from glm_error

                        result = _run_tesseract_image(entry["absolute_path"])
                        engine_used = "tesseract"
                        print(f"GLM→Tesseract fallback for '{entry['original_filename']}': {glm_error}")
                else:
                    result = _run_tesseract_image(entry["absolute_path"])
            except Exception as image_error:
                errors.append(f"{entry['original_filename']}: {image_error}")

                if selected_fallback_policy == "none":
                    break

                continue

            normalized_llm = _normalize_llm_verified(result.get("llm_verified"))
            ner_out = result.get("ner_output") or {}
            images_payload.append({
                "stored_path": entry["stored_path"],
                "original_filename": entry["original_filename"],
                "ocr_text": str(result.get("ocr_text", "")),
                "ner_output": ner_out,
                # Always normalise before the callback — ensures both Tesseract and Qwen
                # produce { field_validation, confidence } with no extra keys.
                "llm_verified": normalized_llm,
                "llm_corrected_text": _build_llm_corrected_text(normalized_llm, ner_out),
                "engine_used": engine_used,
            })

        if errors:
            _callback_payload(job_id, {
                "status": "failed",
                "progress_step": "ocr_failed",
                "error_message": "OCR processing failed: " + " | ".join(errors),
            }, callback_base_url)
            return

        _callback_payload(job_id, {
            "status": "completed",
            "progress_step": "ocr_completed",
            "images": images_payload,
        }, callback_base_url)
    except Exception as exc:
        _callback_payload(job_id, {
            "status": "failed",
            "progress_step": "ocr_failed",
            "error_message": str(exc),
        }, callback_base_url)


@app.post("/api/v1/jobs/upload")
async def upload_job(
    background_tasks: BackgroundTasks,
    job_id: str = Form(...),
    image_manifest: str = Form("[]"),
    images: list[UploadFile] = File(...),
    ocr_engine: str = Form(""),
    fallback_policy: str = Form(""),
    callback_base_url: str = Form(""),
):
    try:
        manifest = json.loads(image_manifest)
        if not isinstance(manifest, list):
            manifest = []
    except json.JSONDecodeError:
        manifest = []

    image_entries: list[dict[str, str]] = []

    for idx, image in enumerate(images):
        content = await image.read()
        absolute_path = _save_upload(image.filename or "upload", content, job_id)
        manifest_row = manifest[idx] if idx < len(manifest) and isinstance(manifest[idx], dict) else {}

        image_entries.append({
            "absolute_path": absolute_path,
            "stored_path": str(manifest_row.get("stored_path", "")),
            "original_filename": str(manifest_row.get("original_filename", image.filename or os.path.basename(absolute_path))),
        })

    normalized_engine = _normalize_engine(ocr_engine)
    normalized_fallback_policy = _normalize_fallback_policy(fallback_policy)

    raw_requested_engine = ocr_engine.strip().lower()
    if raw_requested_engine != "" and raw_requested_engine not in SUPPORTED_OCR_ENGINES:
        raise HTTPException(status_code=422, detail="Unsupported ocr_engine value.")

    raw_requested_policy = fallback_policy.strip().lower()
    if raw_requested_policy != "" and raw_requested_policy not in SUPPORTED_FALLBACK_POLICIES:
        raise HTTPException(status_code=422, detail="Unsupported fallback_policy value.")

    normalized_callback_base_url = _normalize_callback_base_url(callback_base_url)

    background_tasks.add_task(
        _run_batch,
        job_id,
        image_entries,
        normalized_engine,
        normalized_fallback_policy,
        normalized_callback_base_url,
    )

    return {
        "job_id": job_id,
        "status": "accepted",
        "queued_images": len(image_entries),
        "ocr_engine": normalized_engine,
        "fallback_policy": normalized_fallback_policy,
        "callback_base_url": normalized_callback_base_url or OCR_CALLBACK_BASE_URL,
    }


@app.post("/process")
async def process_job(
    job_id: str = Form(...),
    file: UploadFile = File(...)
):

    # Save uploaded file
    safe_filename = Path(file.filename or "upload").name
    file_path = os.path.join(UPLOAD_DIR, f"{job_id}_{safe_filename}")

    with open(file_path, "wb") as f:
        f.write(await file.read())

    print(f"Received image: {file_path}")

    # Run pipeline
    results = orchestrator.process_images([file_path])

    print("\nAll results processed:")
    print(results)

    return {
        "job_id": job_id,
        "results": results
    }



def run_local_test(image_paths):
    """
    Run the pipeline locally without FastAPI.
    Useful for debugging the OCR + NER + LLM pipeline.
    """

    print("\n==============================")
    print("RUNNING LOCAL PIPELINE TEST")
    print("==============================")

    results = orchestrator.process_images(image_paths)

    print("\n===== FINAL RESULTS =====")

    for r in results:
        print("\nIMAGE:", r["image"])
        print("\nOCR TEXT:\n", r["ocr_text"])
        print("\nNER OUTPUT:\n", json.dumps(r["ner_output"], indent=2))
        print("\nLLM VERIFIED:\n", json.dumps(r["llm_verified"], indent=2))

    return results


if __name__ == "__main__":

    import sys

    if len(sys.argv) < 2:
        print("Usage:")
        print("python orchestrator.py image1.jpg image2.jpg")
        sys.exit(1)

    image_paths = sys.argv[1:]

    run_local_test(image_paths)
