# Upstream ollama/ollama runs as root and keeps models under /root/.ollama
# (the ollama-data volume, ~4.7GB). Switching user would mean moving
# OLLAMA_MODELS/STAGE_DIR and re-downloading the model -- accepted risk:
# internal-only service, no published ports. Trivy's AVD-DS-0002 is
# suppressed for this file in /.trivyignore.yaml.
FROM ollama/ollama:0.40.16

# The base image has neither -- needed so entrypoint.sh can fetch the model
# straight from Hugging Face itself.
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
