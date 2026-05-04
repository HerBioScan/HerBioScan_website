from fastapi import FastAPI, UploadFile, File, Request
from fastapi.responses import JSONResponse
from transformers import AutoProcessor, Qwen2_5_VLForConditionalGeneration
import time
import psutil
import torch
import numpy as np
import cv2
from PIL import Image
import io
import os
from ultralytics import YOLO
from qwen_pipeline import process_image
from contextlib import asynccontextmanager

os.environ["TRANSFORMERS_OFFLINE"] = "1"
os.environ["HF_HUB_OFFLINE"] = "1"

# import your Qwen pipeline
# example:
# from transformers import AutoProcessor, AutoModelForVision2Seq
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
# MODEL_NAME=r"C:\Users\maxmi\.cache\huggingface\hub\models--Qwen--Qwen2.5-VL-3B-Instruct\snapshots\66285546d2b821cf421d4f5eb2576359d3770cd3"

# 


HF_CACHE = os.path.join(PIPELINE_ROOT, "hf_cache")
MODEL_PATH = os.path.join(PIPELINE_ROOT, "models", "qwen-vl")

# Keep visual token count bounded for model variants that error above ~1280 tokens.
QWEN_MIN_PIXELS = int(os.getenv("QWEN_MIN_PIXELS", str(256 * 28 * 28)))
QWEN_MAX_PIXELS = int(os.getenv("QWEN_MAX_PIXELS", str(1280 * 28 * 28)))
QWEN_GPU_INDEX = int(os.getenv("QWEN_GPU_INDEX", "0"))
QWEN_DEVICE_MODE = os.getenv("QWEN_DEVICE_MODE", "gpu").strip().lower()

os.environ["HF_HOME"] = HF_CACHE
os.environ["TRANSFORMERS_CACHE"] = HF_CACHE

MODEL_NAME = os.path.join(MODEL_PATH)

device = "cuda" if torch.cuda.is_available() else "cpu"


# ===== LOAD MODEL ON STARTUP =====


@asynccontextmanager
async def lifespan(app: FastAPI):
    print("Loading Qwen model...")

    app.state.text_model = YOLO(TEXT_MODEL_PATH)

    app.state.qwen_processor = AutoProcessor.from_pretrained(
        MODEL_NAME,
        local_files_only=True,
        min_pixels=QWEN_MIN_PIXELS,
        max_pixels=QWEN_MAX_PIXELS,
    )

    gpu_available = torch.cuda.is_available()
    prefer_gpu = QWEN_DEVICE_MODE in {"gpu", "cuda", "gpu_only"}
    use_auto_map = QWEN_DEVICE_MODE == "auto"

    if QWEN_DEVICE_MODE == "gpu_only" and not gpu_available:
        raise RuntimeError("QWEN_DEVICE_MODE=gpu_only but CUDA is not available.")

    load_dtype = torch.float16 if gpu_available else torch.float32

    if prefer_gpu and gpu_available:
        # Keep model weights on a single GPU to avoid disk offloading by device_map="auto".
        model_kwargs = {
            "device_map": {"": QWEN_GPU_INDEX},
            "low_cpu_mem_usage": True,
        }
        app.state.device = f"cuda:{QWEN_GPU_INDEX}"
    elif use_auto_map:
        model_kwargs = {
            "device_map": "auto",
            "low_cpu_mem_usage": True,
        }
        app.state.device = "cuda" if gpu_available else "cpu"
    else:
        model_kwargs = {}
        app.state.device = "cpu"

    app.state.qwen_model = Qwen2_5_VLForConditionalGeneration.from_pretrained(
        MODEL_NAME,
        local_files_only=True,
        torch_dtype=load_dtype,
        **model_kwargs,
    )

    if model_kwargs == {}:
        app.state.qwen_model = app.state.qwen_model.to(app.state.device)

    # Some checkpoints carry sampling defaults that are incompatible with
    # deterministic generate(do_sample=False), causing noisy warning logs.
    generation_config = app.state.qwen_model.generation_config
    for key in ("temperature", "top_p", "top_k"):
        if hasattr(generation_config, key):
            setattr(generation_config, key, None)

    app.state.qwen_model.eval()

    print(f"Qwen model device mode: {QWEN_DEVICE_MODE}, runtime device: {app.state.device}")

    print("Qwen model loaded.")

    yield  # app runs here

    print("Shutting down Qwen service...")


app = FastAPI(title="Qwen OCR Service", lifespan=lifespan)
# ===== HELPER =====
def read_image(file_bytes):
    image = Image.open(io.BytesIO(file_bytes)).convert("RGB")
    return np.array(image)



@app.get("/health")
def health():
    return {"status": "ok"}


# ===== ENDPOINT =====


@app.post("/qwen-ocr")
async def qwen_ocr(request: Request, file: UploadFile = File(...)):
    try:
        # ===== START TIMING =====
        start_time = time.time()

        # ===== SYSTEM BASELINE =====
        process = psutil.Process()
        cpu_before = psutil.cpu_percent(interval=None)
        ram_before = process.memory_info().rss / (1024 ** 2)  # MB

        if torch.cuda.is_available():
            gpu_mem_before = torch.cuda.memory_allocated() / (1024 ** 2)
        else:
            gpu_mem_before = 0

        # ===== READ INPUT =====
        contents = await file.read()
        image = read_image(contents)

        text_model = request.app.state.text_model
        qwen_processor = request.app.state.qwen_processor
        qwen_model = request.app.state.qwen_model

        # ===== PROCESS IMAGE =====
        process_start = time.time()

        result = process_image(
            text_model,
            qwen_processor,
            qwen_model,
            image,
            "debug_results",
            request.app.state.device,
            filename=file.filename
        )

        process_end = time.time()

        # ===== SYSTEM AFTER =====
        cpu_after = psutil.cpu_percent(interval=None)
        ram_after = process.memory_info().rss / (1024 ** 2)

        if torch.cuda.is_available():
            gpu_mem_after = torch.cuda.memory_allocated() / (1024 ** 2)
        else:
            gpu_mem_after = 0

        end_time = time.time()

        # ===== METRICS =====
        metrics = {
            "timing": {
                "total_time_sec": round(end_time - start_time, 3),
                "processing_time_sec": round(process_end - process_start, 3),
            },
            "cpu": {
                "before_percent": cpu_before,
                "after_percent": cpu_after,
            },
            "ram": {
                "before_mb": round(ram_before, 2),
                "after_mb": round(ram_after, 2),
            },
            "gpu": {
                "used": torch.cuda.is_available(),
                "memory_before_mb": round(gpu_mem_before, 2),
                "memory_after_mb": round(gpu_mem_after, 2),
            }
        }

        return JSONResponse({
            "result": result,
            "metrics": metrics
        })

    except Exception as e:
        return JSONResponse(
            status_code=500,
            content={"error": str(e)}
        )

    