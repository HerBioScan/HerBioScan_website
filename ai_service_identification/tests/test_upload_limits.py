import io

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import main


def small_jpeg() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), (120, 130, 140)).save(buf, "JPEG")
    return buf.getvalue()


@pytest.fixture
def client():
    return TestClient(main.app)


@pytest.mark.parametrize("endpoint", ["/predict", "/heatmap"])
def test_accepts_a_normal_image(client, endpoint):
    response = client.post(endpoint, files={"file": ("a.jpg", small_jpeg(), "image/jpeg")})
    assert response.status_code == 200


@pytest.mark.parametrize("endpoint", ["/predict", "/heatmap"])
def test_oversize_file_is_413(client, monkeypatch, endpoint):
    monkeypatch.setattr(main, "MAX_FILE_BYTES", 1000)
    response = client.post(endpoint, files={"file": ("big.jpg", b"x" * 5000, "image/jpeg")})
    assert response.status_code == 413


def test_default_file_cap_is_50_mib():
    assert main.MAX_FILE_BYTES == 50 * 1024 * 1024


@pytest.mark.parametrize("endpoint", ["/predict", "/heatmap"])
def test_undecodable_file_is_422_not_500(client, endpoint):
    response = client.post(endpoint, files={"file": ("x.jpg", b"not an image", "image/jpeg")})
    assert response.status_code == 422


@pytest.mark.parametrize("endpoint", ["/predict", "/heatmap"])
@pytest.mark.parametrize("headers", [{}, {"X-Service-Token": "wrong"}])
def test_missing_or_wrong_service_token_is_401(client, monkeypatch, endpoint, headers):
    monkeypatch.setenv("IDENTIFICATION_API_KEY", "secret")
    response = client.post(endpoint, files={"file": ("a.jpg", small_jpeg(), "image/jpeg")}, headers=headers)
    assert response.status_code == 401


@pytest.mark.parametrize("endpoint", ["/predict", "/heatmap"])
def test_matching_service_token_is_accepted(client, monkeypatch, endpoint):
    monkeypatch.setenv("IDENTIFICATION_API_KEY", "secret")
    response = client.post(
        endpoint,
        files={"file": ("a.jpg", small_jpeg(), "image/jpeg")},
        headers={"X-Service-Token": "secret"},
    )
    assert response.status_code == 200


def test_health_needs_no_service_token(client, monkeypatch):
    monkeypatch.setenv("IDENTIFICATION_API_KEY", "secret")
    assert client.get("/health").status_code == 200
