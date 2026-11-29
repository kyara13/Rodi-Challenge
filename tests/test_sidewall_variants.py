"""Level 1-2 & VLM: sidewall size/DOT variants (glued, hyphenated, D0T, split DOT) and transcription helpers."""
from datetime import date
from types import SimpleNamespace

import cv2
import numpy as np
import pytest

from rodi import level2, vlm
from rodi.level1 import decode_tyre_text

TODAY = date(2026, 11, 28)


def size_load_speed(text: str):
    s = decode_tyre_text(text, today=TODAY)
    return s.width_mm, s.aspect_ratio, s.construction, s.rim_in, s.load_index, s.load_kg, s.speed_symbol, s.max_speed_kmh


@pytest.mark.parametrize("text", [
    "205 55 R16 91V",
    "20555R16 91V",
    "205 / 55 R 16 91 V",
    "MICHELIN 205 55 R16 91V DOT 3423",
    "205-55-16 91V",
    "205-55R16 91V",
    "205-55-R16 91V",
    "205/55/16 91V",
])
def test_glued_no_slash_and_hyphenated_sizes(text):
    assert size_load_speed(text) == (205, 55, "R", 16, 91, 615, "V", 240)


@pytest.mark.parametrize("text,expected", [
    ("22545ZR17 94W XL", (None, 225, 45, "ZR", 17, 94, "W")),
    ("P20555R16 91V", ("P", 205, 55, "R", 16, 91, "V")),
    ("T12580R17 99M", ("T", 125, 80, "R", 17, 99, "M")),
    ("T12580D17 99M", ("T", 125, 80, "D", 17, 99, "M")),
    ("T12080D16 95M", ("T", 120, 80, "D", 16, 95, "M")),
    ("LT 215 75 R15 100/97Q", ("LT", 215, 75, "R", 15, 100, "Q")),
])
def test_prefix_and_construction_variants(text, expected):
    s = decode_tyre_text(text, today=TODAY)
    assert (s.prefix, s.width_mm, s.aspect_ratio, s.construction, s.rim_in, s.load_index, s.speed_symbol) == expected


@pytest.mark.parametrize("text", [
    "205 55 16 91V",
    "195 65 15",
    "12345R67",
    "40555R16",
    "20515R16",
    "20555R08",
    "200-55-16",
])
def test_invalid_or_serial_numbers_are_not_a_size(text):
    assert decode_tyre_text(text, today=TODAY).width_mm is None


def test_rim_letter_is_never_read_as_speed():
    s = decode_tyre_text("205 55 R16", today=TODAY)
    assert s.load_index is None and s.speed_symbol is None


@pytest.mark.parametrize("text,week,year", [
    ("205/55R16 91V DOT XEX92619", 26, 2019),
    ("205/55R16 91V DOTXEX92619", 26, 2019),
    ("205/55R16 91V DOT 34 23", 34, 2023),
    ("205/55R16 91V DOT AF 34 23", 34, 2023),
    ("205/55R16 91V DOT XEX9 34 23", 34, 2023),
    ("205/55R16 91V D.O.T. XEX9 2619", 26, 2019),
    ("205/55R16 91V D0T XEX9 2619", 26, 2019),
    ("205/55R16 91V D0T XEX92619", 26, 2019),
    ("205/55R16 91V DOT 1UA 8KF 0FF 3423", 34, 2023),
    ("205/55R16 91V DOT XEX9 2619 E4 0212345", 26, 2019),
    ("205/55R16 91V DOT XEX9 2619 TL 1234", 26, 2019),
])
def test_dot_variants(text, week, year):
    s = decode_tyre_text(text, today=TODAY)
    assert (s.dot_week, s.dot_year) == (week, year)


def test_long_approval_numbers_are_not_a_dot_date():
    assert decode_tyre_text("205/55R16 91V DOT ABC 0212219", today=TODAY).dot_year is None


def test_level2_join_fields_and_spec_from_transcription_with_raw_all_text():
    t = {
        "brand": "continental",
        "model": "PremiumContact 6",
        "size_text": None,
        "load_speed_text": None,
        "dot_text": None,
        "other_text": "XL",
        "raw_all_text": "CONTINENTAL 22545ZR17 94W D0T AF 34 23",
    }
    joined = level2.join_fields(t)
    assert "22545ZR17" in joined and "XL" in joined
    s = level2.spec_from_transcription(t)
    assert (s.brand, s.model, s.width_mm, s.aspect_ratio, s.construction, s.rim_in) == (
        "Continental", "PremiumContact 6", 225, 45, "ZR", 17
    )
    assert (s.load_index, s.speed_symbol, s.dot_week, s.dot_year, s.extra_load) == (94, "W", 34, 2023, True)


def test_level2_vote_preserves_age_status_and_uses_2048_resolution(monkeypatch, tmp_path):
    img = tmp_path / "wheel.jpg"
    cv2.imwrite(str(img), np.zeros((100, 100, 3), np.uint8))
    seen_max_sides = []
    answers = iter([
        {"size_text": "205/55 R16", "load_speed_text": "91V", "dot_text": None},
        {"size_text": "205/55 R16", "load_speed_text": None, "dot_text": "DOT AF 0514"},
    ])

    def fake_ask(prompt, images, schema=None, model=None, max_side=None):
        seen_max_sides.append(max_side)
        return next(answers)

    monkeypatch.setattr(level2.vlm, "ask_images", fake_ask)
    s = level2.read_sidewall(str(img), reads=2)
    assert seen_max_sides == [2048, 2048]
    assert (s.dot_week, s.dot_year, s.age_status) == (5, 2014, "sustituir")


def test_vlm_public_fallbacks_cache_and_no_sleep_on_404(monkeypatch):
    for m in ("gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"):
        assert m in vlm.GEMINI_FALLBACKS

    calls = []
    sleeps = []
    monkeypatch.setattr(vlm.time, "sleep", lambda s: sleeps.append(s))
    monkeypatch.setattr(vlm, "GEMINI_MODEL", "gemini-retired-preview")
    monkeypatch.setattr(vlm, "GEMINI_FALLBACKS", ["gemini-also-retired", "gemini-2.5-flash"])
    monkeypatch.setattr(vlm, "_LAST_GOOD_MODEL", None)

    def fake_generate_content(*, model, contents, config):
        calls.append(model)
        if model != "gemini-2.5-flash":
            raise RuntimeError("404 NOT_FOUND: model not found")
        return SimpleNamespace(text="ok")

    fake_client = SimpleNamespace(models=SimpleNamespace(generate_content=fake_generate_content))
    monkeypatch.setattr(vlm, "_gemini_client", lambda: fake_client)
    monkeypatch.setattr(vlm, "_gemini_config", lambda schema: None)

    assert vlm._gemini_generate(["hi"], None) == "ok"
    assert calls == ["gemini-retired-preview", "gemini-also-retired", "gemini-2.5-flash"]
    assert vlm._LAST_GOOD_MODEL == "gemini-2.5-flash"
    assert sleeps == []

    # Second call uses cached _LAST_GOOD_MODEL first without hitting retired models again
    calls.clear()
    assert vlm._gemini_generate(["hi again"], None) == "ok"
    assert calls == ["gemini-2.5-flash"]

    # If every model returns 404 NOT_FOUND, raise immediately without sleeping
    monkeypatch.setattr(vlm, "_LAST_GOOD_MODEL", None)
    monkeypatch.setattr(vlm, "GEMINI_FALLBACKS", ["gemini-also-retired"])
    with pytest.raises(vlm.VLMError):
        vlm._gemini_generate(["fail"], None)
    assert sleeps == []
