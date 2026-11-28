"""Nivel 1-2: textos del flanco tal y como los suele transcribir la IA (sin barra, DOT pegado, fecha partida)."""
from datetime import date

import pytest
from fastapi.testclient import TestClient

from rodi.level1 import decode_tyre_text

TODAY = date(2026, 11, 28)


def size_load_speed(text: str):
    s = decode_tyre_text(text, today=TODAY)
    return s.width_mm, s.aspect_ratio, s.construction, s.rim_in, s.load_index, s.load_kg, s.speed_symbol, s.max_speed_kmh


@pytest.mark.parametrize("text", ["205 55 R16 91V", "20555R16 91V", "205 / 55 R 16 91 V", "MICHELIN 205 55 R16 91V DOT 3423"])
def test_size_without_slash_gives_the_right_load_and_speed(text):
    assert size_load_speed(text) == (205, 55, "R", 16, 91, 615, "V", 240)


def test_other_constructions_and_dual_load_without_slash():
    assert size_load_speed("205 55 ZR17 94W XL")[:4] == (205, 55, "ZR", 17)
    s = decode_tyre_text("LT 215 75 R15 100/97Q", today=TODAY)
    assert (s.width_mm, s.rim_in, s.load_index, s.load_index_dual, s.speed_symbol) == (215, 15, 100, 97, "Q")


@pytest.mark.parametrize("text", ["205 55 16 91V", "195 65 15"])
def test_digits_without_construction_letter_are_not_a_size(text):
    assert decode_tyre_text(text, today=TODAY).width_mm is None


def test_rim_letter_is_never_read_as_speed():
    s = decode_tyre_text("205 55 R16", today=TODAY)
    assert s.load_index is None and s.speed_symbol is None


@pytest.mark.parametrize("text,week,year", [
    ("205/55R16 91V DOT XEX92619", 26, 2019),
    ("205/55R16 91V DOTXEX92619", 26, 2019),
    ("205/55R16 91V DOT XEX9 34 23", 34, 2023),
    ("205/55R16 91V D.O.T. XEX9 2619", 26, 2019),
    ("205/55R16 91V D0T XEX9 2619", 26, 2019),
    ("205/55R16 91V DOT 1UA 8KF 0FF 3423", 34, 2023),
    ("205/55R16 91V DOT XEX9 2619 E4 0212345", 26, 2019),
    ("205/55R16 91V DOT XEX9 2619 TL 1234", 26, 2019),
])
def test_dot_variants(text, week, year):
    s = decode_tyre_text(text, today=TODAY)
    assert (s.dot_week, s.dot_year) == (week, year)


def test_long_approval_numbers_are_not_a_dot_date():
    assert decode_tyre_text("205/55R16 91V DOT ABC 0212219", today=TODAY).dot_year is None


def test_api_sidewall_text_without_slash(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://x:y@127.0.0.1:1/none")
    import business.media as media
    monkeypatch.setattr(media, "MEDIA_DIR", tmp_path)
    from presentation.api.main import app
    body = TestClient(app).post("/analyze/sidewall-text", params={"text": "205 55 R16 91V DOT XEX92619"}).json()
    assert (body["width_mm"], body["rim_inches"], body["load_index"], body["load_kg"]) == (205, 16, 91, 615)
    assert (body["speed_rating"], body["speed_kmh"], body["dot"]["week"], body["dot"]["year"]) == ("V", 240, 26, 2019)
