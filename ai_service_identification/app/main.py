# main.py #

import asyncio
import os

from dotenv import load_dotenv

# Before the app imports below: model_loader reads env vars at import time.
load_dotenv()

from fastapi import Depends, FastAPI, HTTPException, UploadFile, File
from fastapi.concurrency import run_in_threadpool
from PIL import Image
import io
from .model_loader import load_everything, STAGE_A_THRESHOLD
from .inference import topk_species_predictions, generate_attention_heatmap, run_stage_a
from .service_auth import check_startup, require_service_token

app = FastAPI()

# Upload limits: stop one request exhausting memory (the heatmap path holds several full-size copies).
MAX_FILE_BYTES = int(os.getenv("AI_MAX_FILE_BYTES", str(50 * 1024 * 1024)))
# Inference is CPU/GPU bound; cap how many run at once so a burst queues instead of piling up memory.
_inference_slots = asyncio.Semaphore(int(os.getenv("AI_MAX_CONCURRENT", "2")))
READ_CHUNK_BYTES = 1024 * 1024


async def _load_image(file: UploadFile) -> Image.Image:
    """Read an upload with a hard byte cap, then decode."""
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await file.read(READ_CHUNK_BYTES)
        if not chunk:
            break
        total += len(chunk)
        if total > MAX_FILE_BYTES:
            raise HTTPException(status_code=413, detail="File exceeds maximum size")
        chunks.append(chunk)

    try:
        image = Image.open(io.BytesIO(b"".join(chunks)))
    except Exception:
        raise HTTPException(status_code=422, detail="Image cannot be decoded")

    try:
        return await run_in_threadpool(image.convert, "RGB")
    except Exception:
        raise HTTPException(status_code=422, detail="Image cannot be decoded")

# Fail fast on a missing shared secret before the (slow) model load.
check_startup()

# Load everything
model, preprocess, class_text_features, unique_labels, meta_map, stage_a_model = load_everything()

@app.get("/health")
async def health():
    return {"status": "ok"}

@app.post("/predict", dependencies=[Depends(require_service_token)])
async def predict(file: UploadFile = File(...)):
    image = await _load_image(file)
    async with _inference_slots:
        return await run_in_threadpool(_predict_sync, image)


def _predict_sync(image: Image.Image) -> dict:
    # Stage 1: valid/invalid check
    if stage_a_model is not None:
        stage_a_result = run_stage_a(image, stage_a_model, threshold=STAGE_A_THRESHOLD)
        if not stage_a_result["is_valid"]:
            return {
                "stage_a": stage_a_result,
                "message": "Image classified as invalid. Species prediction skipped.",
            }
    else:
        stage_a_result = {"skipped": True, "reason": "Stage A model not loaded"}

    # Stage 2: species prediction via BioClip2
    predictions = topk_species_predictions(
        image,
        model,
        preprocess,
        class_text_features,
        unique_labels,
        meta_map
    )

    return {
        "stage_a": stage_a_result,
        "predictions": predictions,
    }

@app.post("/heatmap", dependencies=[Depends(require_service_token)])
async def heatmap(file: UploadFile = File(...)):
    image = await _load_image(file)
    async with _inference_slots:
        result = await run_in_threadpool(
            generate_attention_heatmap,
            image,
            model,
            preprocess,
            class_text_features,
        )

    return {"heatmap": result}