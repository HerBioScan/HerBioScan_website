import json

import requests

import config


def _parse(api_payload: dict) -> dict:
    response = api_payload.get("response") if isinstance(api_payload, dict) else None
    if isinstance(response, str):
        return json.loads(response)
    if isinstance(response, dict):
        return response
    return {}


def call_ollama(model: str, prompt: str, timeout: int) -> tuple:
    """POSTs to Ollama's /api/generate. Returns (parsed_json_dict, error_string)."""
    try:
        resp = requests.post(
            config.LLM_URL,
            json={
                "model": model,
                "prompt": prompt,
                "stream": False,
                "format": "json",
                "options": {"temperature": 0.1},
            },
            timeout=timeout,
        )
        resp.raise_for_status()
        return _parse(resp.json()), ""
    except Exception as exc:
        print(f"Ollama call to '{model}' failed:", exc)
        return {}, str(exc)
