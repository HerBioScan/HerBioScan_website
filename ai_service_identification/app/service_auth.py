"""Shared-secret check for requests coming from Laravel.

Laravel sends ``X-Service-Token`` (config services.identification_pipeline.api_key);
this service compares it with its own ``IDENTIFICATION_API_KEY``.

* Key unset  -> every request is allowed and a warning is logged at startup, so a
  dev stack without keys keeps working.
* Key set    -> requests without the matching header get HTTP 401.
* ``SERVICE_AUTH_REQUIRED=true`` + key unset -> the service refuses to start
  (use this in deployment so a missing secret cannot silently disable the check).
"""
from __future__ import annotations

import hmac
import logging
import os

from fastapi import Header, HTTPException

API_KEY_ENV = "IDENTIFICATION_API_KEY"

logger = logging.getLogger(__name__)


def _truthy(value: str) -> bool:
    return value.strip().lower() in {"1", "true", "yes", "on"}


def configured_key() -> str:
    # Read at call time (not import time) so load_dotenv() ordering and tests do not matter.
    return os.getenv(API_KEY_ENV, "").strip()


def check_startup() -> None:
    """Call once after load_dotenv(). Fails closed when auth is required."""
    if configured_key():
        return

    if _truthy(os.getenv("SERVICE_AUTH_REQUIRED", "")):
        raise RuntimeError(f"SERVICE_AUTH_REQUIRED is set but {API_KEY_ENV} is empty; refusing to start.")

    logger.warning("%s is not set: requests are NOT authenticated. Set it to enforce X-Service-Token.", API_KEY_ENV)


def require_service_token(x_service_token: str = Header(default="")) -> None:
    """FastAPI dependency: use as ``dependencies=[Depends(require_service_token)]``."""
    key = configured_key()
    if not key:
        return

    if not hmac.compare_digest(x_service_token.encode("utf-8"), key.encode("utf-8")):
        raise HTTPException(status_code=401, detail="Invalid or missing service token.")
