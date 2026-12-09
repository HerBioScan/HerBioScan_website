import json
import os
import threading
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Optional
from uuid import uuid4

import numpy as np
import requests
from dotenv import load_dotenv

load_dotenv(Path(__file__).parent.parent / ".env")

from fastapi import BackgroundTasks, Depends, FastAPI, File, Form, HTTPException, UploadFile
from PIL import Image

from glm_pipeline import process_image
from models import load_glm, load_yolo
from multistage import Classifier
from service_auth import check_startup, require_service_token

APP_DIR = os.path.dirname(os.path.abspath(__file__))
PIPELINE_ROOT = os.path.dirname(APP_DIR)
PROJECT_ROOT = os.path.dirname(PIPELINE_ROOT)

DEBUG_RESULTS_DIR = os.path.join(APP_DIR, "debug_results")
UPLOAD_DIR = os.path.join(PROJECT_ROOT, "herbarium_digitisation", "uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)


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


OCR_CALLBACK_BASE_URL = os.getenv("OCR_CALLBACK_URL")
OCR_CALLBACK_TOKEN = os.getenv("OCR_CALLBACK_TOKEN", "")
OCR_CALLBACK_TIMEOUT = _env_int("OCR_CALLBACK_TIMEOUT", 20, aliases=["OCR_CALLBACK_TIMEOUT_SECONDS"])

# Upload limits. The size/file-count caps stop a single request exhausting memory or disk.
OCR_MAX_FILE_BYTES = _env_int("OCR_MAX_FILE_BYTES", 50 * 1024 * 1024)
OCR_MAX_FILES = _env_int("OCR_MAX_FILES", 500)
READ_CHUNK_BYTES = 1024 * 1024

# Fail fast on a missing shared secret before the (slow) model load.
check_startup()

classifier = Classifier()

# Background tasks run in a threadpool; the GLM model is a single shared GPU
# resource, so only one image may generate at a time.
# ponytail: global lock, replace with a job queue if throughput matters.
_glm_lock = threading.Lock()


@asynccontextmanager
async def lifespan(app: FastAPI):
    print("Loading GLM-OCR model...")
    app.state.text_model = load_yolo()
    app.state.glm_processor, app.state.glm_model = load_glm()
    print("GLM-OCR model loaded.")
    yield
    print("Shutting down OCR service...")


app = FastAPI(title="Herbarium GLM OCR Service", lifespan=lifespan)


@app.get("/health")
def health():
    return {"status": "ok"}


def _normalize_callback_base_url(raw_url: Optional[str]) -> Optional[str]:
    value = (raw_url or "").strip()
    if value == "":
        return None

    lowered = value.lower()
    if not lowered.startswith("http://") and not lowered.startswith("https://"):
        raise HTTPException(status_code=422, detail="callback_base_url must start with http:// or https://")

    return value.rstrip("/")


def _normalize_llm_verified(raw_verified: Any) -> dict[str, Any]:
    """
    Produce a clean, standardised llm_verified payload:
        { "field_validation": {...}, "confidence": 0.0–1.0 }

    Strips any extra keys so the frontend always receives a consistent structure
    and never mis-parses stray fields as botanical data.
    """
    if not isinstance(raw_verified, dict):
        return {"field_validation": {}, "confidence": 0.0}

    field_validation = raw_verified.get("field_validation")
    if not isinstance(field_validation, dict):
        field_validation = {}

    try:
        confidence = float(raw_verified.get("confidence", 0))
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


async def _save_upload_streaming(upload: UploadFile, job_id: str) -> str:
    """Stream an upload to disk, aborting (and deleting the partial file) once it exceeds OCR_MAX_FILE_BYTES."""
    safe_name = f"{job_id}_{uuid4().hex}_{Path(upload.filename or 'upload').name}"
    path = os.path.join(UPLOAD_DIR, safe_name)

    if os.path.commonpath([UPLOAD_DIR, os.path.abspath(path)]) != UPLOAD_DIR:
        raise ValueError(f"Rejected upload path outside upload directory: {path}")

    total = 0
    try:
        with open(path, "wb") as f:
            while True:
                chunk = await upload.read(READ_CHUNK_BYTES)
                if not chunk:
                    break
                total += len(chunk)
                if total > OCR_MAX_FILE_BYTES:
                    raise HTTPException(status_code=413, detail=f"File '{upload.filename}' exceeds maximum size")
                f.write(chunk)
    except BaseException:
        if os.path.exists(path):
            os.remove(path)
        raise

    return path


def _run_image(absolute_path: str, filename: str) -> dict[str, Any]:
    """GLM-OCR the image, then Pass 1 regex/taxonomy + Pass 2 guided LLM on the text."""
    with Image.open(absolute_path) as opened:
        image = np.array(opened.convert("RGB"))

    os.makedirs(DEBUG_RESULTS_DIR, exist_ok=True)
    with _glm_lock:
        ocr_text = process_image(
            app.state.text_model,
            app.state.glm_processor,
            app.state.glm_model,
            image,
            DEBUG_RESULTS_DIR,
            filename=filename,
        )

    if ocr_text.strip() == "":
        raise RuntimeError("GLM returned empty OCR result.")

    result = classifier.run(ocr_text)

    return {
        "ocr_text": ocr_text,
        "ner_output": result["fields"],
        "llm_verified": result["llm_verified"],
    }


def _run_batch(
    job_id: str,
    image_entries: list[dict[str, str]],
    callback_base_url: Optional[str],
) -> None:
    _callback_payload(job_id, {
        "status": "running",
        "progress_step": "ocr_running",
    }, callback_base_url)

    try:
        images_payload = []

        for entry in image_entries:
            try:
                result = _run_image(entry["absolute_path"], entry["original_filename"])
            except Exception as image_error:
                _callback_payload(job_id, {
                    "status": "failed",
                    "progress_step": "ocr_failed",
                    "error_message": f"OCR processing failed: {entry['original_filename']}: {image_error}",
                }, callback_base_url)
                return

            normalized_llm = _normalize_llm_verified(result["llm_verified"])
            ner_out = result.get("ner_output") or {}
            images_payload.append({
                "stored_path": entry["stored_path"],
                "original_filename": entry["original_filename"],
                "ocr_text": result["ocr_text"],
                "ner_output": ner_out,
                "llm_verified": normalized_llm,
                "llm_corrected_text": _build_llm_corrected_text(normalized_llm, ner_out),
            })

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


@app.post("/api/v1/jobs/upload", dependencies=[Depends(require_service_token)])
async def upload_job(
    background_tasks: BackgroundTasks,
    job_id: str = Form(...),
    image_manifest: str = Form("[]"),
    images: list[UploadFile] = File(...),
    callback_base_url: str = Form(""),
):
    try:
        manifest = json.loads(image_manifest)
        if not isinstance(manifest, list):
            manifest = []
    except json.JSONDecodeError:
        manifest = []

    # Validate before touching disk so a bad request leaves no orphaned uploads.
    normalized_callback_base_url = _normalize_callback_base_url(callback_base_url)

    if len(images) > OCR_MAX_FILES:
        raise HTTPException(status_code=413, detail=f"Too many files (maximum {OCR_MAX_FILES})")

    image_entries: list[dict[str, str]] = []

    for idx, image in enumerate(images):
        try:
            absolute_path = await _save_upload_streaming(image, job_id)
        except BaseException:
            # A later file failed: don't leave this request's earlier uploads behind.
            for saved in image_entries:
                if os.path.exists(saved["absolute_path"]):
                    os.remove(saved["absolute_path"])
            raise
        manifest_row = manifest[idx] if idx < len(manifest) and isinstance(manifest[idx], dict) else {}

        image_entries.append({
            "absolute_path": absolute_path,
            "stored_path": str(manifest_row.get("stored_path", "")),
            "original_filename": str(manifest_row.get("original_filename", image.filename or os.path.basename(absolute_path))),
        })

    background_tasks.add_task(
        _run_batch,
        job_id,
        image_entries,
        normalized_callback_base_url,
    )

    return {
        "job_id": job_id,
        "status": "accepted",
        "queued_images": len(image_entries),
        "callback_base_url": normalized_callback_base_url or OCR_CALLBACK_BASE_URL,
    }
