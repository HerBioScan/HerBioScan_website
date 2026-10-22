#!/bin/sh
set -e

ollama serve &
SERVE_PID=$!

echo "Waiting for Ollama server to come up..."
until ollama list >/dev/null 2>&1; do
  sleep 1
done

# `ollama pull` (public Ollama registry) commented out for now -- deal with it
# properly later. For now: fetch the Modelfile + GGUF straight from our own HF
# repo (public, no auth) instead, then `ollama create` from it. Staged under
# /root/.ollama (the ollama-data volume), so this only downloads once.
# MODEL="${OLLAMA_MODEL_NAME:-qwen2.5:7b-instruct}"
# ollama pull "${MODEL}"

MODEL="${OLLAMA_MODEL_NAME:-qwen2.5:7b-instruct}"
STAGE_DIR="/root/.ollama/hf-stage/qwen2.5-7b-instruct"
HF_BASE="https://huggingface.co/BlueSR/HerbaScan_Weights/resolve/main/metadata_extraction/ollama/qwen2.5-7b-instruct"

if [ ! -f "${STAGE_DIR}/qwen2.5-7b-instruct-q4_k_m.gguf" ]; then
  echo "Fetching ${MODEL} from Hugging Face..."
  mkdir -p "${STAGE_DIR}"
  curl -fL "${HF_BASE}/Modelfile" -o "${STAGE_DIR}/Modelfile"
  curl -fL "${HF_BASE}/qwen2.5-7b-instruct-q4_k_m.gguf" -o "${STAGE_DIR}/qwen2.5-7b-instruct-q4_k_m.gguf"
fi

echo "Creating model ${MODEL}"
cd "${STAGE_DIR}"
ollama create "${MODEL}" -f Modelfile

wait "${SERVE_PID}"
