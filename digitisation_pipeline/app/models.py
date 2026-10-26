import os

import config

import torch
from transformers import AutoModelForImageTextToText, AutoProcessor, BitsAndBytesConfig
from ultralytics import YOLO

# Forces the GLM-OCR load (below, local_files_only=True) to never hit the network.
# Scoped to this module only - the categorization guide's sentence-transformers
# embedding model (loaded elsewhere) still needs normal cache/network access.
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
os.environ.setdefault("HF_HUB_OFFLINE", "1")


def load_yolo():
    return YOLO(config.TEXT_MODEL_PATH)


def load_glm():
    """Base GLM-OCR (4-bit on GPU) with the LoRA adapter applied when GLM_ADAPTER_PATH is set."""
    # local_files_only: loads from a local path, never downloads from the Hub.
    processor = AutoProcessor.from_pretrained(config.GLM_MODEL_PATH, local_files_only=True)  # nosec B615

    gpu = torch.cuda.is_available()
    mode = config.GLM_DEVICE_MODE
    if mode == "gpu_only" and not gpu:
        raise RuntimeError("GLM_DEVICE_MODE=gpu_only but CUDA is not available.")

    if mode in {"gpu", "cuda", "gpu_only"} and gpu:
        device_map = {"": config.GLM_GPU_INDEX}
    elif mode == "auto":
        device_map = "auto"
    else:
        device_map = None

    kwargs = {"device_map": device_map}
    if gpu:
        kwargs["quantization_config"] = BitsAndBytesConfig(
            load_in_4bit=True, bnb_4bit_compute_dtype=torch.bfloat16
        )

    model = AutoModelForImageTextToText.from_pretrained(  # nosec B615
        config.GLM_MODEL_PATH, local_files_only=True, **kwargs
    )

    if config.GLM_ADAPTER_PATH:
        from peft import PeftModel

        adapter = config.GLM_ADAPTER_PATH
        if not os.path.isabs(adapter):
            adapter = os.path.join(config.ROOT, adapter)
        model = PeftModel.from_pretrained(model, adapter)

    return processor, model.eval()
