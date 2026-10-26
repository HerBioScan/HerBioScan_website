FROM python:3.11-slim

ARG RUNTIME=cpu
LABEL org.opencontainers.image.title="ai-service-identification" \
      org.opencontainers.image.description="FastAPI plant species identification microservice (BioClip2 / open_clip)" \
      ai.identification.runtime="${RUNTIME}"
ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# opencv-python-headless still dynamically links these on Debian slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    libglib2.0-0 \
    libsm6 \
    libxext6 \
    libxrender1 \
    libxcb1 \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY docker/requirements-cpu.txt docker/requirements-gpu.txt ./docker/
RUN pip install --no-cache-dir --timeout 10000 --retries 5 -r docker/requirements-${RUNTIME}.txt

COPY app/ ./app/
COPY data/ ./data/

# models/ is intentionally NOT copied — bind-mounted at runtime (see docker-compose.yml)

# Run as non-root -- the service only reads app/, data/ and the :ro models/
# mount, so it needs no write access to /app.
RUN useradd --system --no-create-home --uid 10001 appuser
USER appuser

EXPOSE 8001

HEALTHCHECK --interval=30s --timeout=5s --start-period=120s \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8001/health')" || exit 1

CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8001"]
