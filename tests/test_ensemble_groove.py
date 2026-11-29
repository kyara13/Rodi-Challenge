"""Tests for the production multi-voter 1 € coin groove ensemble and burst API."""
from pathlib import Path

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from rodi import level3, level3_ensemble

FIX = Path(__file__).parent / "fixtures"


def test_tukey_consensus_rejects_rogue_outlier():
    # Two voters agree around ~4.0 mm, one rogue voter glitches to 0.5 mm -> outlier gets zero weight
    fused = level3_ensemble._tukey_consensus([4.0, 4.1, 0.5], [1.5, 1.2, 1.0], cutoff_mm=1.15)
    assert 3.95 <= fused <= 4.12


def test_ensemble_blank_returns_none(tmp_path):
    blank = tmp_path / "blank.jpg"
    cv2.imwrite(str(blank), np.full((480, 360, 3), 50, dtype=np.uint8))
    assert level3_ensemble.measure_photo(blank) is None
    assert level3.read_groove_sequence([str(blank)]) is None


def test_api_groove_accepts_multi_frame_burst(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://x:y@127.0.0.1:1/none")
    import business.media as media

    monkeypatch.setattr(media, "MEDIA_DIR", tmp_path)
    from presentation.api.main import app

    client = TestClient(app)
    img_bytes = (FIX / "tread_a1_plan_3_5mm.png").read_bytes()
    files = [
        ("file", ("center.png", img_bytes, "image/png")),
        ("frames", ("f1.png", img_bytes, "image/png")),
        ("frames", ("f2.png", img_bytes, "image/png")),
    ]
    res = client.post("/analyze/groove", params={"zone": "center", "use_vlm": False}, files=files)
    assert res.status_code == 200
    body = res.json()
    assert body["method"] == "cv"
    assert abs(body["depth_mm"] - 3.5) <= 0.5
    assert body["debug_image"] is not None
    rel_debug = Path(body["debug_image"]).relative_to("/media")
    assert (tmp_path / rel_debug).exists()
