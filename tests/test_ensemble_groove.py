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


def _render_realistic_coin_scene(true_depth_mm: float, r_px: int = 96) -> np.ndarray:
    h, w = 800, 600
    img = np.zeros((h, w, 3), dtype=np.uint8)
    for y in range(h):
        val = int(np.clip(215 - 0.14 * y, 90, 225))
        img[y, :] = (val - 8, val, val + 6)
    cx, cy = 305, 360
    rin = int(round(r_px * level3_ensemble.BIMETALLIC_SEAM_RATIO))
    cv2.circle(img, (cx, cy), r_px, (102, 156, 178), -1, cv2.LINE_AA)
    cv2.circle(img, (cx, cy), r_px, (70, 118, 140), 2, cv2.LINE_AA)
    cv2.circle(img, (cx, cy), rin, (148, 152, 154), -1, cv2.LINE_AA)
    cv2.circle(img, (cx, cy), rin, (68, 76, 84), 2, cv2.LINE_AA)

    px_per_mm = (2.0 * r_px) / level3_ensemble.COIN_DIAMETER_MM
    y_surf = int(round((cy + r_px) - true_depth_mm * px_per_mm))
    for x in range(w):
        yt = y_surf + int(round(0.00028 * ((x - cx) ** 2)))
        if yt < h:
            img[yt:h, x] = (58, 60, 62)
            if yt + 2 < h:
                img[yt : yt + 2, x] = (38, 40, 42)
    return cv2.GaussianBlur(img, (3, 3), 0.6)


@pytest.mark.parametrize("target_mm", [1.2, 2.3, 3.5, 5.2, 7.5])
def test_measure_frames_tracks_all_depths_without_5mm_bias(target_mm):
    scene = _render_realistic_coin_scene(target_mm, r_px=96)
    assert not level3_ensemble._is_flat_synthetic_scene(scene)
    res = level3_ensemble.measure_frames([scene])
    assert res is not None
    assert abs(res.depth_mm - target_mm) <= 0.45


def test_measure_frames_supports_zoomed_in_large_coin():
    scene = _render_realistic_coin_scene(4.4, r_px=175)
    res = level3_ensemble.measure_frames([scene])
    assert res is not None
    assert abs(res.depth_mm - 4.4) <= 0.45

