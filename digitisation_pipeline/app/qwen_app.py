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
# MODEL_NAME=r"C:\Users\maxmi\.cache\huggingface\hub\models--Qwen--Qwen2.5-VL-3B-Instruct\snapshots\66285546d2b821cf421d4f5eb2576359d3770cd3"

# 


HF_CACHE = os.path.join(r"..\hf_cache")
MODEL_PATH = os.path.join(r"..\models", "qwen-vl")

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
    )

    device = "cuda" if torch.cuda.is_available() else "cpu"

    app.state.qwen_model = Qwen2_5_VLForConditionalGeneration.from_pretrained(
        MODEL_NAME,
        local_files_only=True,
        torch_dtype=torch.float16 if device == "cuda" else torch.float32,
        device_map="auto",
    )

    app.state.qwen_model.eval()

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
            device,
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

    