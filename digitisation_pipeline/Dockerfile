FROM python:3.11-slim

LABEL org.opencontainers.image.title="digitisation-pipeline" \
      org.opencontainers.image.description="FastAPI GLM-OCR + taxonomy cross-check + LLM extraction microservice (GPU required)"

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# opencv-python (non-headless -- same GUI-lib requirement colour_correction hit) +
# libgomp1 for torch/ultralytics.
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 \
    libglib2.0-0 \
    libsm6 \
    libxext6 \
    libxrender1 \
    libxcb1 \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# requirements.txt already pins torch==2.5.1+cu121 via --extra-index-url (correct,
# unlike cc/ai_service_identification's CPU-wheel bug -- nothing to fix here).
#
# The cleanup has to run in this same layer, not a later RUN -- layers are
# append-only, so deleting files in a separate step would hide them from the
# final image's filesystem but not actually shrink it.
COPY requirements.txt .
RUN pip install --no-cache-dir --timeout 100 --retries 5 -r requirements.txt \
    && find /usr/local/lib/python3.11/site-packages -type d -name "__pycache__" -exec rm -rf {} + \
    && find /usr/local/lib/python3.11/site-packages -type d \( -name "tests" -o -name "test" \) -exec rm -rf {} + \
    && find /usr/local/lib/python3.11/site-packages -type f -name "*.pyc" -delete

COPY app/ ./app/
COPY resources/ ./resources/
COPY weights/best_text_detection.pt ./weights/best_text_detection.pt

# models/ (GLM-OCR + adapter, ~2.1GB) is intentionally NOT copied -- bind-mounted
# at runtime (see docker-compose.yml), same pattern as ai_service_identification.

WORKDIR /app/app

# Bakes the categorization-guide Chroma index (Pass 2's retrieval source) from the
# committed YAML under resources/categorization_guide/ -- deterministic from source,
# so it's build-time, not a runtime step. Downloads sentence-transformers/all-mpnet-
# base-v2 into hf_cache/ in the process (needs network at build time only).
RUN python build_guide_index.py

EXPOSE 8002

HEALTHCHECK --interval=30s --timeout=5s --start-period=180s \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8002/health')" || exit 1

CMD ["python", "-m", "uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8002"]
