# ai_service_identification

FastAPI plant species identification microservice (BioClip2 / open_clip). Serves on port **8001**.

## Prerequisites

- Docker (Desktop or Engine)
- For the **GPU** image only: an NVIDIA GPU, driver, and the NVIDIA Container Toolkit
- The `models/` folder (~3.45GB of weights) — **not** included in the image or in git. Get it separately from a teammate, then place it next to wherever you run the container.

## Quick start

Run from a directory containing your `models/` folder:

```
docker run --rm -p 8001:8001 -v ./models:/app/models:ro <dockerhub-namespace>/ai-service-identification:cpu
```

```
docker run --rm --gpus all -p 8001:8001 -v ./models:/app/models:ro <dockerhub-namespace>/ai-service-identification:gpu
```

Replace `<dockerhub-namespace>` once the images are pushed to Docker Hub.

Check it's up:
```
curl http://localhost:8001/health
```

## Building from source

If you have this repo cloned instead of pulling from Docker Hub, use Docker Compose from inside this directory:

```
docker compose up
```

For GPU (same terminal session, since the env var only lasts for it):
```
$env:RUNTIME="gpu"; docker compose -f docker-compose.yml -f docker-compose.gpu.yml up
```

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `STAGE_A_THRESHOLD` | `0.7` | Confidence threshold for the valid/invalid image gate |
