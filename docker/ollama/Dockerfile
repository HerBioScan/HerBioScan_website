FROM ollama/ollama:0.32.6

# The base image has neither -- needed so entrypoint.sh can fetch the model
# straight from Hugging Face itself.
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
