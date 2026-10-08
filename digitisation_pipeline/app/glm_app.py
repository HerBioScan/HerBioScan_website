import asyncio
import io
import os
from contextlib import asynccontextmanager

import numpy as np
from fastapi import FastAPI, File, Request, UploadFile
from fastapi.responses import JSONResponse
from PIL import Image

from glm_pipeline import process_image
from models import load_glm, load_yolo

APP_DIR = os.path.dirname(os.path.abspath(__file__))
DEBUG_RESULTS_DIR = os.path.join(APP_DIR, "debug_results")


@asynccontextmanager
async def lifespan(app: FastAPI):
    print("Loading GLM-OCR model...")
    app.state.text_model = load_yolo()
    app.state.glm_processor, app.state.glm_model = load_glm()
    print("GLM-OCR model loaded.")
    yield
    print("Shutting down GLM OCR service...")


app = FastAPI(title="GLM OCR Service", lifespan=lifespan)


def _read_image(data: bytes):
    return np.array(Image.open(io.BytesIO(data)).convert("RGB"))


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/glm-ocr")
async def glm_ocr(request: Request, file: UploadFile = File(...)):
    try:
        image = _read_image(await file.read())
        os.makedirs(DEBUG_RESULTS_DIR, exist_ok=True)

        loop = asyncio.get_event_loop()
        text = await loop.run_in_executor(
            None,
            lambda: process_image(
                request.app.state.text_model,
                request.app.state.glm_processor,
                request.app.state.glm_model,
                image,
                DEBUG_RESULTS_DIR,
                filename=file.filename,
            ),
        )
        return JSONResponse({"result": text})
    except Exception as exc:
        return JSONResponse(status_code=500, content={"error": str(exc)})
