import io
import struct
import zlib

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import main


def bomb_png(width: int, height: int) -> bytes:
    """Tiny PNG whose header claims a huge canvas."""

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(b"")) + chunk(b"IEND", b"")


def small_jpeg() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), (120, 130, 140)).save(buf, "JPEG")
    return buf.getvalue()


@pytest.fixture
def client(monkeypatch):
    # Stop the background task from running (and calling back) during limit tests.
    async def noop(*_args, **_kwargs):
        return None

    monkeypatch.setattr(main, "process_and_callback", noop)
    return TestClient(main.app)


def post(client, files):
    return client.post(
        "/api/v1/jobs/upload",
        data={"job_id": "j1"},
        files=[("images", (name, content, "image/jpeg")) for name, content in files],
    )


def test_accepts_a_normal_upload(client):
    assert post(client, [("a.jpg", small_jpeg())]).status_code == 200


def test_rejects_oversize_file_with_413(client, monkeypatch):
    monkeypatch.setattr(main, "MAX_FILE_BYTES", 1000)
    assert post(client, [("big.jpg", b"x" * 5000)]).status_code == 413


def test_oversize_check_aborts_while_reading(client, monkeypatch):
    # Reads in READ_CHUNK_BYTES pieces, so the cap trips before the whole file is buffered.
    monkeypatch.setattr(main, "MAX_FILE_BYTES", 10)
    monkeypatch.setattr(main, "READ_CHUNK_BYTES", 4)
    assert post(client, [("big.jpg", b"x" * 100)]).status_code == 413


def test_rejects_too_many_files_with_413(client, monkeypatch):
    monkeypatch.setattr(main, "MAX_FILES", 2)
    assert post(client, [(f"{i}.jpg", small_jpeg()) for i in range(3)]).status_code == 413


def test_default_file_cap_is_50_mib():
    assert main.MAX_FILE_BYTES == 50 * 1024 * 1024


def test_normal_image_still_evaluated(monkeypatch):
    result = main.evaluate_image(
        main.InMemoryImage(filename="a.jpg", stored_path="a.jpg", content=small_jpeg())
    )
    assert all(reason["code"] != "decode_failed" for reason in result["reasons"])


def test_worker_pool_is_bounded():
    assert main._POOL._max_workers == main.MAX_WORKERS


def test_pillow_hard_bomb_limit_is_still_a_clean_reject():
    # 20000x20000 trips Pillow's own DecompressionBombError at open(); it must stay a reject, not a 500.
    result = main.evaluate_image(
        main.InMemoryImage(filename="b.png", stored_path="b.png", content=bomb_png(20000, 20000))
    )
    assert result["decision"] == "reject"
