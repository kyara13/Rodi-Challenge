"""Duplicate merging must not swallow real damages (rodi.level5.merge_duplicate_damages)."""
import pytest

from rodi import frames, level5
from rodi.schemas import Damage


def D(i, zone, t0, t1, desc="rayada", sev="media"):
    return Damage(id=i, zone=zone, description=desc, severity=sev, t_start=t0, t_end=t1)


@pytest.mark.parametrize("name,damages,expected", [
    ("mirror and side panel stay apart",
     [D(1, "Retrovisor izquierdo", 10, 10), D(2, "Lateral izquierdo", 11, 11, "abolladura")], 2),
    ("scratch and dent on one door stay apart",
     [D(1, "Puerta delantera izquierda", 10, 10, "rayada"), D(2, "Puerta delantera izquierda", 11, 11, "abolladura")], 2),
    ("no chain: bumper, rear light, tailgate, bumper again",
     [D(1, "Paragolpes trasero", 30, 31), D(2, "Piloto trasero", 33, 33), D(3, "Portón trasero", 35, 36),
      D(4, "Paragolpes trasero, centro", 38, 38)], 4),
    ("walk along the left side keeps all 5",
     [D(1, "Aleta delantera izquierda", 10, 10), D(2, "Puerta delantera izquierda", 12, 12),
      D(3, "Puerta trasera izquierda", 14, 15), D(4, "Aleta trasera izquierda", 17, 17),
      D(5, "Lateral izquierdo, estribo", 19, 20)], 5),
    ("same scratch seen twice merges",
     [D(1, "Puerta trasera derecha", 20, 21, "rayada larga"), D(2, "puerta TRASERA derecha", 22, 22, "rozadura")], 1),
    ("same damage, other wording of the part, merges",
     [D(1, "Paragolpes delantero izquierdo", 4, 5, "marca"), D(2, "Parachoques delantero, izquierda", 6, 6, "rozadura")], 1),
    ("long seen damage is not stretched over the whole side",
     [D(1, "Puerta delantera izquierda", 10, 10), D(2, "Puerta delantera izquierda", 11.5, 11.5),
      D(3, "Puerta delantera izquierda", 13, 13), D(4, "Puerta delantera izquierda", 14.5, 14.5)], 2),
])
def test_merge(name, damages, expected):
    assert len(level5.merge_duplicate_damages(damages)) == expected, name


def test_windows_overlap_and_shrink(tmp_path):
    import cv2
    import numpy as np
    path = str(tmp_path / "v.mp4")
    w = cv2.VideoWriter(path, cv2.VideoWriter_fourcc(*"mp4v"), 10, (640, 360))
    for i in range(120):  # 12 s
        w.write(np.full((360, 640, 3), i % 255, np.uint8))
    w.release()
    wins = frames.extract_video_windows(path, sample_fps=1.0, window_size=6, overlap=1, max_side=320)
    assert [round(t[0]) for t, _ in wins] == [0, 5, 10]
    assert wins[0][0][-1] == wins[1][0][0]          # last frame of one window starts the next
    assert max(wins[0][1][0].size) == 320          # frames shrunk


def test_empty_sheet_is_an_error_when_nothing_was_analysed(monkeypatch, tmp_path):
    def fail(*a, **k):
        raise RuntimeError("GEMINI_API_KEY not set")
    monkeypatch.setattr(level5.vlm, "ask_video", fail)
    monkeypatch.setattr(level5.vlm, "ask_images", fail)
    monkeypatch.setattr(level5.frames, "extract_video_windows", lambda *a, **k: [([0.0, 1.0], [None, None])])
    with pytest.raises(RuntimeError, match="no analizado"):
        level5.inspect_video("video.mp4", tmp_path)


def test_frames_come_from_the_original_video(monkeypatch, tmp_path):
    seen = {}
    monkeypatch.setattr(level5.vlm, "ask_video", lambda *a, **k: {"damages": []})
    monkeypatch.setattr(level5.frames, "extract_video_windows", lambda path, **k: seen.setdefault("windows", path) and [])
    monkeypatch.setattr(level5.frames, "save_damage_frames", lambda path, *a, **k: seen.setdefault("photos", path))
    level5.inspect_video("small_720p.mp4", tmp_path, frames_video="original_4k.mp4")
    assert seen["windows"] == "original_4k.mp4"


def test_roof_seen_at_three_times_is_one_damage():
    ds = [D(1, "Techo", 5, 11, "pintura quemada"), D(2, "Techo", 48, 55, "masilla e imprimación visibles"),
          D(3, "techo", 60, 65, "pintura quemada o decolorada")]
    assert len(level5.merge_duplicate_damages(ds)) == 1


def test_lost_paint_is_not_a_missing_part():
    ds = [D(1, "aleta delantera izquierda", 32, 35, "Abolladura con daño y pérdida de pintura"),
          D(2, "Aleta delantera izquierda", 35, 40, "Rasponazo grande con pérdida de pintura")]
    assert level5._damage_type(ds[1].description) == "scratch"
    assert len(level5.merge_duplicate_damages(ds)) == 2  # dent vs scratch: still two damages


def test_tyre_wear_is_not_body_damage():
    assert level5._is_tyre_only("Neumático delantero derecho")
    assert not level5._is_tyre_only("Llanta delantera derecha")
    assert not level5._is_tyre_only("Puerta delantera izquierda")


def test_same_door_far_apart_in_time_stays_two():
    ds = [D(1, "Puerta delantera izquierda", 10, 11), D(2, "Puerta delantera izquierda", 60, 61)]
    assert len(level5.merge_duplicate_damages(ds)) == 2
