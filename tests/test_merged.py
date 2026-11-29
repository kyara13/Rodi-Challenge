"""Tests for the pieces merged into George's base: L1 extras, the ring coin reader, zone naming, L5 resilience."""
from datetime import date
from pathlib import Path

import pytest
from PIL import Image

from rodi import level3, level5
from rodi.level1 import decode_tyre_text
from rodi.schemas import Damage

FIX = Path(__file__).parent / "fixtures"
TODAY = date(2026, 11, 28)


def test_level1_commercial_dual_load_and_prefix():
    s = decode_tyre_text("235/65R16C 115/113R DOT 0124", today=TODAY)
    assert (s.commercial, s.load_kg, s.load_kg_dual, s.speed_symbol) == (True, 1215, 1150, "R")
    assert s.age_status == "ok"
    assert decode_tyre_text("LT265/70R17 121/118S").prefix == "LT"
    assert decode_tyre_text("P215/65R16 98T").prefix == "P"


def test_level1_age_status_and_heavy_load():
    assert decode_tyre_text("205/55 R16 91V DOT 2319", today=TODAY).age_status == "revisar"
    assert decode_tyre_text("205/55 R16 91V DOT 0115", today=TODAY).age_status == "sustituir"
    s = decode_tyre_text("215/75 R17.5 135/133J")
    assert (s.load_kg, s.load_kg_dual, s.speed_symbol) == (2180, 2060, "J")


def test_level1_future_dot_is_rejected():
    assert decode_tyre_text("205/55R16 91V DOT 4B2X 5226", today=TODAY).dot_year is None


@pytest.mark.parametrize("name,truth", [
    ("tread_a1_illegal_1_2mm.png", 1.2), ("tread_a1_replace_2_3mm.png", 2.3),
    ("tread_a1_plan_3_5mm.png", 3.5), ("tread_a1_ok_6_0mm.png", 6.0)])
def test_ring_reader_within_half_mm(name, truth):
    r = level3.read_groove(str(FIX / name))
    assert r is not None and r.method == "ring"
    assert abs(r.depth_mm - truth) <= 0.5


def test_zone_names_beat_upload_order(tmp_path):
    paths = [str(tmp_path / n) for n in ("car1_outer.jpg", "car1_inner.jpg", "car1_centro.jpg")]
    assert level3.assign_zones(paths) == [("outer_mm", paths[0]), ("inner_mm", paths[1]), ("center_mm", paths[2])]
    unnamed = [str(tmp_path / n) for n in ("a.jpg", "b.jpg", "c.jpg")]
    assert [z for z, _ in level3.assign_zones(unnamed)] == ["inner_mm", "center_mm", "outer_mm"]


def test_measure_tread_three_named_photos(tmp_path):
    paths = []
    for zone, src in (("inner", "tread_a1_replace_2_3mm.png"), ("centro", "tread_a1_plan_3_5mm.png"),
                      ("ext", "tread_a1_ok_6_0mm.png")):
        dst = tmp_path / f"tyre_{zone}.png"
        dst.write_bytes((FIX / src).read_bytes())
        paths.append(str(dst))
    t = level3.measure_tread(list(reversed(paths)), use_vlm=False)
    assert t.method == "cv"
    assert abs(t.inner_mm - 2.3) <= 0.5 and abs(t.center_mm - 3.5) <= 0.5 and abs(t.outer_mm - 6.0) <= 0.5


def test_measure_groove_no_coin_no_vlm(tmp_path):
    blank = tmp_path / "blank.png"
    Image.new("RGB", (400, 300), (40, 40, 40)).save(blank)
    assert level3.measure_groove(str(blank), use_vlm=False) == (None, "none")


def test_level5_survives_whole_video_failure(monkeypatch, tmp_path):
    def boom(*a, **k):
        raise RuntimeError("503")

    window_damage = {"damages": [{"id": 1, "zone": "Puerta trasera derecha", "description": "Rayada",
                                  "severity": "media", "t_start": 2.0, "t_end": 2.0, "status": "confirmado"}]}
    monkeypatch.setattr(level5.vlm, "ask_video", boom)
    monkeypatch.setattr(level5.frames, "extract_video_windows", lambda *a, **k: [([0.0, 1.0, 2.0], [None] * 3)])
    monkeypatch.setattr(level5.frames, "save_damage_frames", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("io")))

    def ask_images(prompt, images, schema=None, **kwargs):
        return window_damage if schema is level5.DamageBatch else {"answer": "yes", "bbox": None}

    monkeypatch.setattr(level5.vlm, "ask_images", ask_images)
    c = level5.inspect_video("video.mp4", tmp_path)
    assert [d.zone for d in c.damages] == ["Puerta trasera derecha"]
    assert any("no disponible" in n for n in c.notes) and any("fotos" in n for n in c.notes)


def test_level5_raises_when_nothing_can_run(monkeypatch, tmp_path):
    monkeypatch.setattr(level5.vlm, "ask_video", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("no key")))
    monkeypatch.setattr(level5.frames, "extract_video_windows", lambda *a, **k: [])
    with pytest.raises(RuntimeError):
        level5.inspect_video("video.mp4", tmp_path)
