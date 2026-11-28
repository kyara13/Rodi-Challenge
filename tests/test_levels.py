import json
from datetime import date

import cv2
import numpy as np
import pytest

from rodi import level2
from rodi.level1 import decode_tyre_text
from rodi.level3 import measure_tread
from rodi.level3_cv import COIN_D_MM, find_coins
from rodi.level4 import build_report, status_for, wear_pattern
from rodi.render import report_html
from rodi.schemas import TreadDepth, TyreResult

TODAY = date(2026, 11, 28)


# ---------- level 1 ----------

def test_reference_example():
    s = decode_tyre_text("205/55 R16 91V 3423", today=TODAY)
    assert (s.width_mm, s.aspect_ratio, s.construction, s.rim_in) == (205, 55, "R", 16)
    assert (s.load_index, s.load_kg, s.speed_symbol, s.max_speed_kmh) == (91, 615, "V", 240)
    assert (s.dot_week, s.dot_year) == (34, 2023)
    assert 3.0 <= s.age_years < 3.5


@pytest.mark.parametrize("text,expected", [
    ("205/55r16 91v", (205, 55, 16, 91, "V")),
    ("205 / 55 R 16 91 V", (205, 55, 16, 91, "V")),
    ("P215/65 R16 98H M+S", (215, 65, 16, 98, "H")),
    ("225/40ZR18 92(Y) XL", (225, 40, 18, 92, "Y")),
    ("235/65R16C 115/113R", (235, 65, 16, 115, "R")),
    ("michelin primacy 4 205/55r16 91v dot ex 4f 2r 3423", (205, 55, 16, 91, "V")),
    ("195/65R15 91T DOT XXXX 0119", (195, 65, 15, 91, "T")),
])
def test_variants(text, expected):
    s = decode_tyre_text(text, today=TODAY)
    assert (s.width_mm, s.aspect_ratio, s.rim_in, s.load_index, s.speed_symbol) == expected


def test_flags_and_brand():
    s = decode_tyre_text("Continental 225/40ZR18 92Y XL M+S RunFlat", today=TODAY)
    assert s.brand == "Continental" and s.extra_load and s.winter and s.runflat


def test_bom_is_ignored(tmp_path):
    from grade import run
    src = tmp_path / "bom.txt"
    src.write_bytes("\ufeff205/55 R16 91V 3423\n".encode("utf-8"))
    run(1, src, tmp_path / "o", use_vlm=False)
    rec = json.loads((tmp_path / "o" / "line_001.json").read_text(encoding="utf-8"))
    assert rec["input"] == "205/55 R16 91V 3423" and rec["result"]["width_mm"] == 205


def test_future_dot_rejected():
    assert decode_tyre_text("205/55 R16 91V DOT 5226", today=TODAY).dot_year is None


@pytest.mark.parametrize("text", ["", "   ", "garbage 99", "DOT", "///"])
def test_never_crashes(text):
    s = decode_tyre_text(text, today=TODAY)
    assert s.width_mm is None


# ---------- level 2 (VLM mocked) ----------

def test_level2_joins_and_decodes(monkeypatch, tmp_path):
    img = tmp_path / "side.jpg"
    cv2.imwrite(str(img), np.zeros((50, 50, 3), np.uint8))
    fake = {"size_text": "205/55 R16", "load_speed_text": "91V", "dot_text": "EX 4F 2R 3423",
            "brand": "MICHELIN", "model": "Primacy 4", "other_text": None}
    monkeypatch.setattr(level2.vlm, "ask_images", lambda *a, **k: fake)
    s = level2.read_sidewall(str(img))
    assert (s.width_mm, s.load_kg, s.dot_year, s.brand, s.model) == (205, 615, 2023, "Michelin", "Primacy 4")


def test_level2_majority_vote_beats_one_misread(monkeypatch, tmp_path):
    img = tmp_path / "side.jpg"
    cv2.imwrite(str(img), np.zeros((50, 50, 3), np.uint8))
    answers = iter([
        {"size_text": "225/55R16", "load_speed_text": "94W"},
        {"size_text": "205/55R16", "load_speed_text": "94W"},
        {"size_text": "205/55R16", "load_speed_text": "94W"},
    ])
    monkeypatch.setattr(level2.vlm, "ask_images", lambda *a, **k: next(answers))
    s = level2.read_sidewall(str(img), reads=3)
    assert s.width_mm == 205 and s.load_kg == 670 and s.max_speed_kmh == 270


def test_level2_error_is_reported(monkeypatch, tmp_path):
    img = tmp_path / "side.jpg"
    cv2.imwrite(str(img), np.zeros((50, 50, 3), np.uint8))
    monkeypatch.setattr(level2.vlm, "ask_images", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("no key")))
    s = level2.read_sidewall(str(img))
    assert s.width_mm is None and s.notes


# ---------- level 3 (synthetic coin photos) ----------

def coin_photo(depths, r=80, seed=0):
    rng = np.random.default_rng(seed)
    img = np.full((600, 320 * len(depths) + 80, 3), 35, np.uint8)
    img = cv2.add(img, rng.integers(0, 25, img.shape, dtype=np.uint8))
    for i, d in enumerate(depths):
        cx, surface = 200 + 320 * i, 320
        cy = surface + d * (2 * r / COIN_D_MM) - r
        cv2.circle(img, (cx, int(round(cy))), r, (40, 170, 210), -1)
        cv2.circle(img, (cx, int(round(cy))), int(r * 16.25 / 23.25), (190, 190, 190), -1)
        cv2.rectangle(img, (cx - r - 30, surface), (cx + r + 30, 599), (30, 30, 30), -1)
    return cv2.GaussianBlur(img, (3, 3), 0)


@pytest.mark.parametrize("depths", [[1.6, 4.0, 7.5], [2.2, 2.9, 3.1], [8.0, 6.5, 5.0]])
def test_coin_depth_three_coins(depths):
    coins = find_coins(coin_photo(depths))
    assert len(coins) == 3
    for c, d in zip(coins, depths):
        assert abs(c.depth_mm - d) < 0.3


def test_50_cent_coin_all_gold():
    r, d50 = 90, 24.25
    img = np.full((600, 400, 3), 35, np.uint8)
    for depth in (2.0, 6.0):
        img[:] = 35
        cy = 320 + depth * (2 * r / d50) - r
        cv2.circle(img, (200, int(round(cy))), r, (40, 150, 200), -1)  # nordic gold, no silver centre
        cv2.rectangle(img, (80, 320), (320, 599), (30, 30, 30), -1)
        coins = find_coins(cv2.GaussianBlur(img, (3, 3), 0), coin_d_mm=d50)
        assert len(coins) == 1 and abs(coins[0].depth_mm - depth) < 0.3


def test_measure_tread_three_photos(tmp_path):
    paths = []
    for name, d in [("inner", 3.0), ("center", 4.0), ("outer", 5.0)]:
        p = tmp_path / f"t1_{name}.jpg"
        cv2.imwrite(str(p), coin_photo([d], r=100), [cv2.IMWRITE_JPEG_QUALITY, 92])
        paths.append(str(p))
    t = measure_tread(paths, use_vlm=False)
    assert t.method == "cv"
    for got, want in zip((t.inner_mm, t.center_mm, t.outer_mm), (3.0, 4.0, 5.0)):
        assert abs(got - want) < 0.4


def test_measure_tread_no_coin_no_vlm(tmp_path):
    p = tmp_path / "blank.jpg"
    cv2.imwrite(str(p), np.full((200, 200, 3), 30, np.uint8))
    t = measure_tread([str(p)], use_vlm=False)
    assert t.method == "none" and t.inner_mm is None


# ---------- level 4 ----------

@pytest.mark.parametrize("mm,status", [(1.2, "ilegal"), (1.6, "cambiar"), (2.2, "cambiar"), (3.0, "planificar"),
                                       (3.9, "planificar"), (4.0, "correcto"), (8.0, "correcto"), (None, None)])
def test_thresholds(mm, status):
    assert status_for(mm) == status


def test_wear_patterns():
    assert "interior" in wear_pattern(TreadDepth(inner_mm=2.0, center_mm=3.5, outer_mm=4.0))
    assert "alta" in wear_pattern(TreadDepth(inner_mm=5.0, center_mm=3.5, outer_mm=5.0))
    assert "baja" in wear_pattern(TreadDepth(inner_mm=3.0, center_mm=5.0, outer_mm=3.2))
    assert wear_pattern(TreadDepth(inner_mm=4.0, center_mm=4.2, outer_mm=4.1)) == "Desgaste uniforme"


def deck_example():
    def t(pos, mm):
        return TyreResult(position=pos, tread=TreadDepth(inner_mm=mm, center_mm=mm, outer_mm=mm))
    return [t("DI", 4.8), t("DD", 4.5), t("TI", 2.7), t("TD", 2.9)]


def test_deck_example_change_rear_axle():
    r = build_report(deck_example())
    assert any("eje trasero" in x and x.startswith("Cambiar") for x in r.recommendations)
    assert not any("eje delantero" in x for x in r.recommendations)


def test_illegal_is_urgent_and_old_tyre():
    tyres = deck_example()
    tyres[0].tread = TreadDepth(inner_mm=1.2, center_mm=1.3, outer_mm=1.2)
    tyres[1].spec = decode_tyre_text("205/55 R16 91V DOT 0114", today=TODAY)
    r = build_report(tyres)
    assert "inmediato" in r.recommendations[0]
    assert any("antigüedad" in x for x in r.recommendations)


def test_report_handles_missing_data():
    r = build_report([TyreResult(position="DI")])
    html = report_html(r)
    assert "sin medir" in html and r.summary


# ---------- grade.py ----------

def test_grade_level1_and_4(tmp_path):
    from grade import run
    src = tmp_path / "in.txt"
    src.write_text("205/55 R16 91V 3423\n\nnonsense\n", encoding="utf-8")
    ok, failed = run(1, src, tmp_path / "o1", use_vlm=False)
    assert (ok, failed) == (2, 0)
    rec = json.loads((tmp_path / "o1" / "line_001.json").read_text(encoding="utf-8"))
    assert rec["result"]["load_kg"] == 615 and rec["error"] is None

    tyres = tmp_path / "car.json"
    tyres.write_text(json.dumps({"plate": "1543 LBN", "tyres": [t.model_dump() for t in deck_example()]}))
    ok, failed = run(4, tyres, tmp_path / "o4", use_vlm=False)
    assert ok == 1 and (tmp_path / "o4" / "car.html").exists()


def test_grade_level3_grouping(tmp_path):
    from grade import run
    folder = tmp_path / "tread"
    folder.mkdir()
    for name, d in [("cocheA_outer", 5.0), ("cocheA_inner", 3.0), ("cocheA_center", 4.0)]:
        cv2.imwrite(str(folder / f"{name}.jpg"), coin_photo([d], r=100))
    ok, failed = run(3, folder, tmp_path / "o3", use_vlm=False)
    rec = json.loads((tmp_path / "o3" / "cocheA.json").read_text(encoding="utf-8"))
    assert ok == 1 and abs(rec["result"]["inner_mm"] - 3.0) < 0.4 and abs(rec["result"]["outer_mm"] - 5.0) < 0.4


# ---------- level 5 sheet + entry/exit comparison (no model calls) ----------

def _dmg(i, zone, desc="x", status="pendiente"):
    from rodi.schemas import Damage
    return Damage(id=i, zone=zone, description=desc, severity="media", t_start=1, t_end=2, status=status)


def test_new_damages_since_entry():
    from rodi.checkout import new_damages
    from rodi.schemas import VehicleCheckin
    entry = VehicleCheckin(damages=[_dmg(1, "Puerta delantera derecha"), _dmg(2, "Paragolpes trasero, esquina izquierda")])
    exit_ = VehicleCheckin(damages=[_dmg(1, "Puerta delantera derecha", "rayada"),
                                    _dmg(2, "Aleta trasera derecha", "golpe"),
                                    _dmg(3, "Paragolpes trasero izquierdo", "picotazos")])
    assert [d.zone for d in new_damages(entry, exit_)] == ["Aleta trasera derecha"]


def test_checkin_sheet_renders(tmp_path):
    from rodi.render import checkin_html
    from rodi.schemas import VehicleCheckin
    img = tmp_path / "f.jpg"
    cv2.imwrite(str(img), np.full((40, 60, 3), 200, np.uint8))
    d = _dmg(1, "Capó", "Picotazos de piedra", "confirmado")
    d.frame_path, d.bbox = str(img), [0.1, 0.1, 0.2, 0.2]
    html = checkin_html(VehicleCheckin(plate="1543 LBN", damages=[d]), new_ids={1})
    assert "1543 LBN" in html and "data:image/jpeg;base64" in html and "NUEVO" in html and "Confirmado" in html
    assert "no se aprecian desperfectos" in checkin_html(VehicleCheckin())
