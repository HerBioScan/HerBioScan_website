import io
import os

import pytest
from fastapi.testclient import TestClient
from PIL import Image

import app as ocr_app


def small_jpeg() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), (120, 130, 140)).save(buf, "JPEG")
    return buf.getvalue()


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(ocr_app, "UPLOAD_DIR", str(tmp_path))
    monkeypatch.setattr(ocr_app, "_run_batch", lambda *a, **k: None)  # no OCR during limit tests
    monkeypatch.setattr(ocr_app, "OCR_CALLBACK_BASE_URL", "http://localhost/callback")
    return TestClient(ocr_app.app)  # no `with`: lifespan (model loading) is skipped


def post(client, files):
    return client.post(
        "/api/v1/jobs/upload",
        data={"job_id": "j1"},
        files=[("images", (name, content, "image/jpeg")) for name, content in files],
    )


def test_accepts_a_normal_upload(client, tmp_path):
    assert post(client, [("a.jpg", small_jpeg())]).status_code == 200
    assert len(os.listdir(tmp_path)) == 1


def test_oversize_file_is_413_and_partial_file_removed(client, tmp_path, monkeypatch):
    monkeypatch.setattr(ocr_app, "OCR_MAX_FILE_BYTES", 1000)
    monkeypatch.setattr(ocr_app, "READ_CHUNK_BYTES", 100)
    assert post(client, [("big.jpg", b"x" * 5000)]).status_code == 413
    assert os.listdir(tmp_path) == []


def test_later_oversize_file_removes_earlier_uploads_of_the_request(client, tmp_path, monkeypatch):
    monkeypatch.setattr(ocr_app, "OCR_MAX_FILE_BYTES", 100_000)
    ok = small_jpeg()
    assert len(ok) < 100_000
    monkeypatch.setattr(ocr_app, "OCR_MAX_FILE_BYTES", len(ok) + 10)
    assert post(client, [("a.jpg", ok), ("big.jpg", b"x" * (len(ok) + 500))]).status_code == 413
    assert os.listdir(tmp_path) == []


def test_too_many_files_is_413_and_nothing_written(client, tmp_path, monkeypatch):
    monkeypatch.setattr(ocr_app, "OCR_MAX_FILES", 2)
    assert post(client, [(f"{i}.jpg", small_jpeg()) for i in range(3)]).status_code == 413
    assert os.listdir(tmp_path) == []


def test_default_file_cap_is_50_mib():
    assert ocr_app.OCR_MAX_FILE_BYTES == 50 * 1024 * 1024
