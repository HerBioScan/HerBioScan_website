import asyncio
from fastapi import FastAPI, UploadFile, File, Request
from fastapi.responses import JSONResponse
from transformers import AutoProcessor, AutoModelForImageTextToText, BitsAndBytesConfig
import torch
import numpy as np
from PIL import Image
import io
import os
from ultralytics import YOLO
from glm_pipeline import process_image
from contextlib import asynccontextmanager

os.environ["TRANSFORMERS_OFFLINE"] = "1"
os.environ["HF_HUB_OFFLINE"] = "1"

APP_DIR = os.path.dirname(os.path.abspath(__file__))
PIPELINE_ROOT = os.path.dirname(APP_DIR)
TEXT_MODEL_PATH = os.path.join(PIPELINE_ROOT, "weights", "best_text_detection.pt")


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


_load_local_env()

HF_CACHE = os.path.join(PIPELINE_ROOT, "hf_cache")
GLM_MODEL_PATH = os.path.join(PIPELINE_ROOT, "models", "glm-ocr")

GLM_GPU_INDEX = int(os.getenv("GLM_GPU_INDEX", "0"))
GLM_DEVICE_MODE = os.getenv("GLM_DEVICE_MODE", "gpu").strip().lower()

os.environ["HF_HOME"] = HF_CACHE
os.environ["TRANSFORMERS_CACHE"] = HF_CACHE


# ===== LOAD MODEL ON STARTUP =====
@asynccontextmanager
async def lifespan(app: FastAPI):
    print("Loading GLM-OCR model...")

    app.state.text_model = YOLO(TEXT_MODEL_PATH)

    app.state.glm_processor = AutoProcessor.from_pretrained(
        GLM_MODEL_PATH,
        local_files_only=True,
    )

    gpu_available = torch.cuda.is_available()
    prefer_gpu = GLM_DEVICE_MODE in {"gpu", "cuda", "gpu_only"}
    use_auto_map = GLM_DEVICE_MODE == "auto"

    if GLM_DEVICE_MODE == "gpu_only" and not gpu_available:
        raise RuntimeError("GLM_DEVICE_MODE=gpu_only but CUDA is not available.")

    if prefer_gpu and gpu_available:
        # Keep model weights on a single GPU to avoid disk offloading by device_map="auto".
        device_map = {"": GLM_GPU_INDEX}
        app.state.device = f"cuda:{GLM_GPU_INDEX}"
    elif use_auto_map:
        device_map = "auto"
        app.state.device = "cuda" if gpu_available else "cpu"
    else:
        device_map = None
        app.state.device = "cpu"

    bnb_config = BitsAndBytesConfig(
        load_in_4bit=True,
        bnb_4bit_compute_dtype=torch.bfloat16,
    )

    app.state.glm_model = AutoModelForImageTextToText.from_pretrained(
        GLM_MODEL_PATH,
        local_files_only=True,
        quantization_config=bnb_config,
        device_map=device_map,
    )

    if device_map is None:
        app.state.glm_model = app.state.glm_model.to(app.state.device)

    app.state.glm_model.eval()

    print(f"GLM-OCR device mode: {GLM_DEVICE_MODE}, runtime device: {app.state.device}")
    print("GLM-OCR model loaded.")

    yield  # app runs here

    print("Shutting down GLM OCR service...")


app = FastAPI(title="GLM OCR Service", lifespan=lifespan)


# ===== HELPER =====
def read_image(file_bytes):
    image = Image.open(io.BytesIO(file_bytes)).convert("RGB")
    return np.array(image)


@app.get("/health")
def health():
    return {"status": "ok"}


# ===== ENDPOINT =====
@app.post("/glm-ocr")
async def glm_ocr(request: Request, file: UploadFile = File(...)):
    try:
        # ===== READ INPUT =====
        contents = await file.read()
        image = read_image(contents)

        text_model = request.app.state.text_model
        glm_processor = request.app.state.glm_processor
        glm_model = request.app.state.glm_model

        # ===== PROCESS IMAGE =====
        # Run blocking torch inference in a thread executor so the async event
        # loop stays alive and the TCP connection doesn't appear dead to the caller.
        loop = asyncio.get_event_loop()
        result = await loop.run_in_executor(
            None,
            lambda: process_image(
                text_model,
                glm_processor,
                glm_model,
                image,
                "debug_results",
                request.app.state.device,
                filename=file.filename,
            ),
        )

        return JSONResponse({"result": result})

    except Exception as e:
        return JSONResponse(
            status_code=500,
            content={"error": str(e)}
        )
