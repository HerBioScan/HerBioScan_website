"""Tests for app/service_auth.py. Run from the service folder: python -m unittest discover -s tests

The module is loaded by file path so none of the service's heavy imports
(models, ...) run.
"""
import importlib.util
import os
import pathlib
import unittest
from unittest import mock

from fastapi import HTTPException

_MODULE_PATH = pathlib.Path(__file__).resolve().parents[1] / "app" / "service_auth.py"
_spec = importlib.util.spec_from_file_location("service_auth_under_test", _MODULE_PATH)
service_auth = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(service_auth)

KEY_ENV = service_auth.API_KEY_ENV


def _env(**values):
    """Patch os.environ with only these variables (no inherited keys)."""
    return mock.patch.dict(os.environ, values, clear=True)


class RequireServiceTokenTest(unittest.TestCase):
    def test_allows_everything_when_key_is_unset(self):
        with _env():
            self.assertIsNone(service_auth.require_service_token(""))
            self.assertIsNone(service_auth.require_service_token("anything"))

    def test_rejects_missing_header_when_key_is_set(self):
        with _env(**{KEY_ENV: "secret"}):
            with self.assertRaises(HTTPException) as ctx:
                service_auth.require_service_token("")
            self.assertEqual(ctx.exception.status_code, 401)

    def test_rejects_wrong_token_when_key_is_set(self):
        with _env(**{KEY_ENV: "secret"}):
            with self.assertRaises(HTTPException) as ctx:
                service_auth.require_service_token("nope")
            self.assertEqual(ctx.exception.status_code, 401)

    def test_accepts_matching_token(self):
        with _env(**{KEY_ENV: "secret"}):
            self.assertIsNone(service_auth.require_service_token("secret"))

    def test_whitespace_only_key_counts_as_unset(self):
        with _env(**{KEY_ENV: "   "}):
            self.assertIsNone(service_auth.require_service_token("whatever"))


class CheckStartupTest(unittest.TestCase):
    def test_warns_but_starts_when_key_is_missing_and_not_required(self):
        with _env():
            with self.assertLogs(service_auth.logger, level="WARNING"):
                service_auth.check_startup()

    def test_refuses_to_start_when_required_and_key_is_missing(self):
        with _env(SERVICE_AUTH_REQUIRED="true"):
            with self.assertRaises(RuntimeError):
                service_auth.check_startup()

    def test_starts_quietly_when_key_is_set(self):
        with _env(**{KEY_ENV: "secret"}):
            with self.assertNoLogs(service_auth.logger, level="WARNING"):
                service_auth.check_startup()


if __name__ == "__main__":
    unittest.main()
