FROM python:3.15-slim

WORKDIR /app

# libglib2.0-0 is the one native lib opencv-python-headless still dlopens at
# import time even without GUI support.
RUN apt-get update && apt-get install -y --no-install-recommends \
        libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app

# Run as non-root -- the service only reads its code and processes images
# in memory, so it needs no write access to /app.
RUN useradd --system --no-create-home --uid 10001 appuser
USER appuser

# Config comes entirely from env vars injected by `docker run -e` / compose
# `env_file:` -- no .env is baked into the image (see IQC_* in .env.example).
EXPOSE 9001

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:9001/health', timeout=3)" || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "9001"]
