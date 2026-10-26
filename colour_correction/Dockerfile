FROM python:3.11-slim

WORKDIR /app

# GUI libs for full opencv-python (torch.hub's yolov5 loader enforces this
# exact package by name at runtime, so -headless isn't an option here -- see
# requirements.txt); git is required because torch.hub's yolov5 loader
# clones/updates the hub repo into the image at build time below.
RUN apt-get update && apt-get install -y --no-install-recommends \
        libglib2.0-0 \
        libgl1 \
        libsm6 \
        libxext6 \
        libxrender1 \
        libxcb1 \
        libgomp1 \
        git \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app

# CC_WEIGHTS_PATH (weights/herbarium_region.pt) is gitignored and not baked
# into the image -- mount it, along with CC_OUTPUT_DIR, as volumes.
# load_detector() clones ultralytics/yolov5 into ~/.cache/torch/hub on first
# startup (needs GitHub access) -- mount that dir as a volume too so it
# survives container recreation instead of re-cloning every time. Runs as
# non-root appuser, so that's /home/appuser/.cache/torch/hub.
RUN useradd --system --create-home --uid 10001 appuser \
    && mkdir -p /app/weights /app/corrected_output /home/appuser/.cache/torch/hub \
    && chown -R appuser:appuser /app/corrected_output /home/appuser/.cache
USER appuser

EXPOSE 9002

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:9002/health', timeout=3)" || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "9002"]
