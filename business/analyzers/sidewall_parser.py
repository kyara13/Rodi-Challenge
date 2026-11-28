"""Nivel 1: interpretar el texto del flanco ("205/55 R16 91V DOT 3423").

El motor es rodi.level1 (tablas ETRTO completas, DOT, XL, M+S, C, LT...);
aquí solo se traduce su resultado al contrato de la app (business.domain.models.Sidewall).
"""
from rodi.level1 import decode_tyre_text
from rodi.schemas import TyreSpec

from business.domain.models import DotDate, Sidewall


def to_sidewall(spec: TyreSpec | None, image: str | None = None) -> Sidewall:
    if spec is None:
        return Sidewall(image=image)
    dot = None
    if spec.dot_week and spec.dot_year and 1 <= spec.dot_week <= 53:
        dot = DotDate(week=spec.dot_week, year=spec.dot_year, age_years=int(round(spec.age_years or 0)))
    return Sidewall(
        image=image,
        raw_text=spec.raw_text,
        width_mm=spec.width_mm,
        aspect_ratio=spec.aspect_ratio,
        construction=spec.construction,
        rim_inches=spec.rim_in,
        load_index=spec.load_index,
        load_kg=spec.load_kg,
        speed_rating=spec.speed_symbol,
        speed_kmh=spec.max_speed_kmh,
        brand=spec.brand,
        model=spec.model,
        dot=dot,
        extra_load=spec.extra_load,
        winter=spec.winter,
        age_status=spec.age_status,
        notes=list(spec.notes),
        confidence=spec.confidence,
    )


def parse(text: str) -> Sidewall:
    return to_sidewall(decode_tyre_text(text))
