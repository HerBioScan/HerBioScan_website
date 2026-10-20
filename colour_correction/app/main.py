from __future__ import annotations

import asyncio
import concurrent.futures
import io
import json
import logging
import os
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import cv2
import httpx
import numpy as np
from fastapi import BackgroundTasks, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from PIL import Image, ImageOps
from dotenv import load_dotenv

load_dotenv()

logging.basicConfig(
    level=logging.INFO,
    format="[CC Service] %(asctime)s %(levelname)s %(message)s",
)
logger = logging.getLogger("cc-service")

app = FastAPI(title="Colour Correction Service", version="0.1.0")

CALLBACK_URL = os.getenv("CC_CALLBACK_URL", "")
CALLBACK_TOKEN = os.getenv("CC_CALLBACK_TOKEN", "")
CALLBACK_TIMEOUT_SECONDS = float(os.getenv("CC_CALLBACK_TIMEOUT_SECONDS", "30"))
CALLBACK_MAX_RETRIES = int(os.getenv("CC_CALLBACK_MAX_RETRIES", "3"))
CALLBACK_RETRY_DELAY_SECONDS = float(os.getenv("CC_CALLBACK_RETRY_DELAY_SECONDS", "1.5"))

OUTPUT_DIR = Path(os.getenv("CC_OUTPUT_DIR", "./corrected_output"))
WEIGHTS_PATH = Path(os.getenv("CC_WEIGHTS_PATH", "weights/herbarium_region.pt"))
MAX_FILE_BYTES = int(os.getenv("CC_MAX_FILE_BYTES", str(50 * 1024 * 1024)))
MAX_FILES = int(os.getenv("CC_MAX_FILES", "500"))
# One pool shared by every job so concurrent jobs cannot multiply decode memory.
MAX_WORKERS = int(os.getenv("CC_MAX_WORKERS", "2"))
# Delete corrected files older than this many hours (0 = never).
OUTPUT_TTL_HOURS = float(os.getenv("CC_OUTPUT_TTL_HOURS", "0"))
READ_CHUNK_BYTES = 1024 * 1024
_POOL = concurrent.futures.ThreadPoolExecutor(max_workers=MAX_WORKERS, thread_name_prefix="cc")

_detector = None
_detector_load_error: str | None = None


@dataclass
class InMemoryImage:
    filename: str
    stored_path: str
    content: bytes


@app.on_event("startup")
def load_detector_on_startup() -> None:
    # Loaded once at process startup and reused for every image/job -- not
    # per request -- since torch.hub.load() is expensive and the model has
    # no per-image state.
    global _detector, _detector_load_error
    from . import colour_correct

    try:
        logger.info("Loading colour-card detector from %s", WEIGHTS_PATH)
        _detector = colour_correct.load_detector(WEIGHTS_PATH)
        logger.info("Detector loaded successfully.")
    except Exception as exc:  # noqa: BLE001 - surface any load failure as a 503, not a crash
        _detector_load_error = str(exc)
        logger.error("Detector failed to load: %s", _detector_load_error)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok" if _detector is not None else "degraded"}


@app.get("/api/v1/corrected/{corrected_path:path}")
def get_corrected_image(corrected_path: str) -> FileResponse:
    """Laravel pulls the corrected file through here (mirrors HerbaScan's
    result-file download pattern) so it can archive it to SeaweedFS --
    OUTPUT_DIR is this process's local disk, not shared storage."""
    requested = (OUTPUT_DIR / corrected_path).resolve()

    try:
        requested.relative_to(OUTPUT_DIR.resolve())
    except ValueError:
        raise HTTPException(status_code=404, detail="Corrected image not found")

    if not requested.is_file():
        raise HTTPException(status_code=404, detail="Corrected image not found")

    return FileResponse(requested)


async def _read_limited(upload: UploadFile) -> bytes:
    """Read an upload in chunks, aborting as soon as it exceeds MAX_FILE_BYTES."""
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(READ_CHUNK_BYTES)
        if not chunk:
            break
        total += len(chunk)
        if total > MAX_FILE_BYTES:
            raise HTTPException(status_code=413, detail=f"File '{upload.filename}' exceeds maximum size")
        chunks.append(chunk)
    return b"".join(chunks)


def _prune_output() -> None:
    if OUTPUT_TTL_HOURS <= 0 or not OUTPUT_DIR.exists():
        return
    cutoff = time.time() - OUTPUT_TTL_HOURS * 3600
    for path in OUTPUT_DIR.rglob("*"):
        try:
            if path.is_file() and path.stat().st_mtime < cutoff:
                path.unlink()
        except OSError:
            logger.warning("Could not prune %s", path)


@app.post("/api/v1/jobs/upload")
async def upload_job(
    background_tasks: BackgroundTasks,
    job_id: str = Form(...),
    image_manifest: str | None = Form(default=None),
    images: list[UploadFile] = File(...),
) -> dict[str, Any]:
    if _detector is None:
        raise HTTPException(
            status_code=503,
            detail=f"Colour-card detector is not available: {_detector_load_error or 'not loaded'}",
        )

    if len(images) > MAX_FILES:
        raise HTTPException(status_code=413, detail=f"Too many files (maximum {MAX_FILES})")

    manifest = _parse_manifest(image_manifest)

    buffered: list[InMemoryImage] = []
    for index, upload in enumerate(images):
        content = await _read_limited(upload)

        mapped = manifest[index] if index < len(manifest) else {}
        stored_path = str(mapped.get("stored_path") or upload.filename or f"image-{index}")
        buffered.append(
            InMemoryImage(
                filename=str(upload.filename or f"image-{index}"),
                stored_path=stored_path,
                content=content,
            )
        )

    background_tasks.add_task(process_and_callback, job_id, buffered)

    logger.info(
        "Accepted CC job_id=%s with %s image(s). Processing queued.",
        job_id,
        len(buffered),
    )

    return {
        "job_id": job_id,
        "status": "accepted",
        "queued_images": len(buffered),
    }


def _parse_manifest(raw_manifest: str | None) -> list[dict[str, Any]]:
    if not raw_manifest:
        return []

    try:
        data = json.loads(raw_manifest)
    except json.JSONDecodeError:
        return []

    if not isinstance(data, list):
        return []

    return [item for item in data if isinstance(item, dict)]


async def process_and_callback(job_id: str, images: list[InMemoryImage]) -> None:
    logger.info("Processing CC job_id=%s", job_id)

    loop = asyncio.get_running_loop()
    await loop.run_in_executor(None, _prune_output)
    tasks = [loop.run_in_executor(_POOL, evaluate_image, img) for img in images]
    results = list(await asyncio.gather(*tasks))

    for result in results:
        logger.info(
            "Image processed job_id=%s file=%s decision=%s",
            job_id,
            result.get("filename"),
            result.get("decision"),
        )

    corrected = sum(1 for r in results if r["decision"] == "corrected")
    skipped = sum(1 for r in results if r["decision"] == "skipped")
    failed = sum(1 for r in results if r["decision"] == "failed")

    payload = {
        "status": "completed",
        "summary": {
            "corrected": corrected,
            "skipped": skipped,
            "failed": failed,
            "total": len(results),
        },
        "images": results,
    }

    logger.info(
        "CC summary job_id=%s corrected=%s skipped=%s failed=%s total=%s",
        job_id,
        corrected,
        skipped,
        failed,
        len(results),
    )

    await post_callback(job_id, payload)


def evaluate_image(image: InMemoryImage) -> dict[str, Any]:
    from . import colour_correct

    try:
        pil_image = Image.open(io.BytesIO(image.content))
        pil_image = ImageOps.exif_transpose(pil_image)
        rgb_image = pil_image.convert("RGB")
    except Exception:
        return {
            "stored_path": image.stored_path,
            "filename": image.filename,
            "status": "completed",
            "decision": "failed",
            "corrected_path": None,
            "reasons": [{"code": "decode_failed", "message": "Image cannot be decoded."}],
            "metrics": {},
        }

    img_rgb = np.array(rgb_image)

    try:
        corrected_rgb, diagnostics = colour_correct.correct_image(img_rgb, _detector)
    except RuntimeError as exc:
        return {
            "stored_path": image.stored_path,
            "filename": image.filename,
            "status": "completed",
            "decision": "skipped",
            "corrected_path": None,
            "reasons": [{"code": "card_not_detected", "message": str(exc)}],
            "metrics": {},
        }
    except Exception as exc:  # noqa: BLE001 - unexpected pipeline failure, don't crash the batch
        logger.exception("Unexpected error correcting %s", image.stored_path)
        return {
            "stored_path": image.stored_path,
            "filename": image.filename,
            "status": "completed",
            "decision": "failed",
            "corrected_path": None,
            "reasons": [{"code": "correction_failed", "message": str(exc)}],
            "metrics": {},
        }

    try:
        corrected_path = _write_corrected_image(image.stored_path, corrected_rgb)
    except ValueError as exc:
        return {
            "stored_path": image.stored_path,
            "filename": image.filename,
            "status": "completed",
            "decision": "failed",
            "corrected_path": None,
            "reasons": [{"code": "invalid_path", "message": str(exc)}],
            "metrics": {},
        }

    return {
        "stored_path": image.stored_path,
        "filename": image.filename,
        "status": "completed",
        "decision": "corrected",
        "corrected_path": corrected_path,
        "reasons": [],
        "metrics": diagnostics,
    }


def _write_corrected_image(stored_path: str, corrected_rgb: np.ndarray) -> str:
    """Write the corrected image alongside the original's relative path
    under OUTPUT_DIR, suffixed so it never collides with the source file.
    In production OUTPUT_DIR would point at the same shared uploads
    directory Laravel already uses, so this relative path becomes the
    corrected_path the callback reports back."""
    relative = Path(stored_path)
    corrected_relative = relative.with_name(f"{relative.stem}_corrected{relative.suffix or '.jpg'}")
    destination = OUTPUT_DIR / corrected_relative
    # stored_path comes from the client manifest: refuse absolute paths and ".." escapes.
    try:
        destination.resolve().relative_to(OUTPUT_DIR.resolve())
    except ValueError:
        raise ValueError("stored_path escapes the output directory") from None
    destination.parent.mkdir(parents=True, exist_ok=True)

    corrected_bgr = cv2.cvtColor(corrected_rgb, cv2.COLOR_RGB2BGR)
    cv2.imwrite(str(destination), corrected_bgr)

    return str(corrected_relative)


async def post_callback(job_id: str, payload: dict[str, Any]) -> None:
    if not CALLBACK_URL:
        logger.warning("Callback skipped for job_id=%s because callback env is missing", job_id)
        return

    url = f"{CALLBACK_URL.rstrip('/')}/{job_id}/status"
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {CALLBACK_TOKEN}",
    }

    attempts = max(1, CALLBACK_MAX_RETRIES)

    async with httpx.AsyncClient(timeout=CALLBACK_TIMEOUT_SECONDS) as client:
        for attempt in range(1, attempts + 1):
            try:
                response = await client.post(url, headers=headers, json=payload)
            except httpx.TimeoutException as exc:
                logger.warning(
                    "Callback timeout for job_id=%s attempt=%s/%s timeout=%ss error=%s",
                    job_id,
                    attempt,
                    attempts,
                    CALLBACK_TIMEOUT_SECONDS,
                    str(exc),
                )
            except httpx.RequestError as exc:
                logger.warning(
                    "Callback request error for job_id=%s attempt=%s/%s error=%s",
                    job_id,
                    attempt,
                    attempts,
                    str(exc),
                )
            else:
                if response.is_success:
                    logger.info("Callback delivered for job_id=%s with status_code=%s", job_id, response.status_code)
                    return

                logger.error(
                    "Callback failed for job_id=%s attempt=%s/%s status_code=%s body=%s",
                    job_id,
                    attempt,
                    attempts,
                    response.status_code,
                    response.text,
                )

            if attempt < attempts:
                await asyncio.sleep(max(0.0, CALLBACK_RETRY_DELAY_SECONDS))

    logger.error(
        "Callback permanently failed for job_id=%s after %s attempt(s)",
        job_id,
        attempts,
    )
