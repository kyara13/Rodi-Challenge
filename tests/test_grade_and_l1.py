"""Grading script grouping, zone order and level 1 without the slash."""
import shutil
from pathlib import Path

import pytest

import grade
from rodi import level3
from rodi.level1 import decode_tyre_text

FIX = Path(__file__).parent / "fixtures"
PHOTO = FIX / "tread_a1_ok_6_0mm.png"


def _items(folder):
    return {name: [p.name for p in paths] for name, paths in grade.level3_items(folder)}


def test_two_tyres_in_one_folder_stay_apart(tmp_path):
    for t in ("01", "02"):
        for z in ("inner", "center", "outer"):
            shutil.copy(PHOTO, tmp_path / f"tyre_{t}_{z}.png")
    items = _items(tmp_path)
    assert set(items) == {"tyre_01", "tyre_02"}
    assert items["tyre_01"] == ["tyre_01_inner.png", "tyre_01_center.png", "tyre_01_outer.png"]


def test_loose_photos_next_to_subfolders_are_graded(tmp_path):
    (tmp_path / "DI").mkdir()
    shutil.copy(PHOTO, tmp_path / "DI" / "inner.png")
    shutil.copy(PHOTO, tmp_path / "TD_inner.png")
    assert set(_items(tmp_path)) == {"DI", "TD"}


def test_named_zones_win_even_when_one_photo_has_no_name():
    zones = dict((p, z) for z, p in level3.assign_zones(["x_outer.png", "y_inner.png", "z.png"]))
    assert zones == {"x_outer.png": "outer_mm", "y_inner.png": "inner_mm", "z.png": "center_mm"}


def test_single_letter_file_names_are_not_zones():
    assert level3.zone_from_name("c.jpg") is None
    assert level3.zone_from_name("car1_c.jpg") == "center_mm"


@pytest.mark.parametrize("text", ["205 55 R16 91V", "michelin primacy 4 205 55 r16 91v DOT 3423"])
def test_size_without_slash(text):
    s = decode_tyre_text(text)
    assert (s.width_mm, s.aspect_ratio, s.rim_in, s.load_index, s.load_kg, s.speed_symbol) == (205, 55, 16, 91, 615, "V")


def test_no_wrong_load_from_the_rim():
    s = decode_tyre_text("hola R16")
    assert s.load_index is None and s.speed_symbol is None
