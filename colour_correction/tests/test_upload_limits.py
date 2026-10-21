import io

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import main


def small_jpeg() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), (120, 130, 140)).save(buf, "JPEG")
    return buf.getvalue()


@pytest.fixture
def client(monkeypatch):
    async def noop(*_args, **_kwargs):
        return None

    monkeypatch.setattr(main, "process_and_callback", noop)
    monkeypatch.setattr(main, "_detector", object())  # pretend the detector loaded
    return TestClient(main.app)


def post(client, files, manifest=None):
    data = {"job_id": "j1"}
    if manifest is not None:
        data["image_manifest"] = manifest
    return client.post(
        "/api/v1/jobs/upload",
        data=data,
        files=[("images", (name, content, "image/jpeg")) for name, content in files],
    )


def test_accepts_a_normal_upload(client):
    assert post(client, [("a.jpg", small_jpeg())]).status_code == 200


def test_rejects_oversize_file_with_413(client, monkeypatch):
    monkeypatch.setattr(main, "MAX_FILE_BYTES", 1000)
    assert post(client, [("big.jpg", b"x" * 5000)]).status_code == 413


def test_rejects_too_many_files_with_413(client, monkeypatch):
    monkeypatch.setattr(main, "MAX_FILES", 2)
    assert post(client, [(f"{i}.jpg", small_jpeg()) for i in range(3)]).status_code == 413


def test_default_file_cap_is_50_mib():
    assert main.MAX_FILE_BYTES == 50 * 1024 * 1024


@pytest.mark.parametrize("bad", ["../escape.jpg", "a/../../escape.jpg"])
def test_write_rejects_paths_escaping_output_dir(tmp_path, monkeypatch, bad):
    monkeypatch.setattr(main, "OUTPUT_DIR", tmp_path / "out")
    with pytest.raises(ValueError):
        main._write_corrected_image(bad, np.zeros((4, 4, 3), dtype=np.uint8))
    assert not (tmp_path / "escape_corrected.jpg").exists()


def test_write_accepts_normal_relative_path(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "OUTPUT_DIR", tmp_path / "out")
    result = main._write_corrected_image("job/a.jpg", np.zeros((4, 4, 3), dtype=np.uint8))
    assert (tmp_path / "out" / result).exists()


def test_prune_removes_only_old_files(tmp_path, monkeypatch):
    import os
    import time

    monkeypatch.setattr(main, "OUTPUT_DIR", tmp_path)
    monkeypatch.setattr(main, "OUTPUT_TTL_HOURS", 1)
    old, new = tmp_path / "old.jpg", tmp_path / "new.jpg"
    old.write_bytes(b"x")
    new.write_bytes(b"x")
    stale = time.time() - 7200
    os.utime(old, (stale, stale))

    main._prune_output()

    assert not old.exists() and new.exists()


def test_worker_pool_is_bounded():
    assert main._POOL._max_workers == main.MAX_WORKERS
