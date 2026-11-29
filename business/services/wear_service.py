"""Caso de uso: predecir cuándo hay que cambiar cada neumático con su ritmo de desgaste real (historial en Tiger Data).

Con una sola visita no hay ritmo: se usa la estimación genérica de tire_rules (remaining_km_estimate).
Con dos o más visitas se ajusta una recta mm/día (y mm/km si hay kilometraje) desde el último cambio de neumático.
"""
from datetime import date, timedelta

import numpy as np

from business.domain.models import Inspection, WearForecast, WearPoint, WorkshopDashboard
from business.rules.tire_rules import LEGAL_MIN_MM, REPLACE_MM
from persistence.repositories import wear_repository

POSITIONS = ("FL", "FR", "RL", "RR")
DAYS_PER_MONTH = 30.44
NEW_TIRE_JUMP_MM = 1.0       # si entre dos visitas el dibujo SUBE más que esto, es un neumático nuevo
MIN_WEAR_MM_PER_DAY = 0.0005
MIN_SPAN_DAYS = 30           # con visitas muy seguidas, 0,1 mm de error de medida parecería un desgaste enorme
MAX_FORECAST_DAYS = 3 * 365
CALL_WINDOW_DAYS = 60
DASHBOARD_DAYS = 7


def _one_per_day(points: list[WearPoint]) -> list[WearPoint]:
    by_day: dict[date, WearPoint] = {}
    for p in points:
        kept = by_day.get(p.day)
        if kept is None or p.min_mm < kept.min_mm:
            by_day[p.day] = WearPoint(day=p.day, min_mm=p.min_mm, mileage_km=p.mileage_km or (kept and kept.mileage_km),
                                      demo=p.demo or bool(kept and kept.demo))
    return sorted(by_day.values(), key=lambda p: p.day)


def _since_last_new_tire(points: list[WearPoint]) -> tuple[list[WearPoint], date | None]:
    start, replaced = 0, None
    for n in range(1, len(points)):
        if points[n].min_mm - points[n - 1].min_mm > NEW_TIRE_JUMP_MM:
            start, replaced = n, points[n].day
    return points[start:], replaced


def forecast_tire(position: str, points: list[WearPoint]) -> WearForecast:
    points, replaced = _since_last_new_tire(_one_per_day(points))
    result = WearForecast(position=position, points=points, replaced_since=replaced, demo=any(p.demo for p in points))
    if len(points) < 2:
        return result
    origin = points[0].day
    days = np.array([(p.day - origin).days for p in points], dtype=float)
    if days[-1] < MIN_SPAN_DAYS:
        return result
    mm = np.array([p.min_mm for p in points])
    slope, intercept = (float(v) for v in np.polyfit(days, mm, 1))
    result.mm_per_month = round(max(-slope, 0.0) * DAYS_PER_MONTH, 2)
    if slope >= -MIN_WEAR_MM_PER_DAY:
        return result
    last = days[-1]
    for threshold, field in ((REPLACE_MM, "replace_date"), (LEGAL_MIN_MM, "legal_date")):
        x = max((threshold - intercept) / slope, last)
        if x - last <= MAX_FORECAST_DAYS:
            setattr(result, field, origin + timedelta(days=round(x)))
    with_km = [p for p in points if p.mileage_km]
    if len({p.mileage_km for p in with_km}) >= 2:
        km_slope, km_intercept = (float(v) for v in np.polyfit([p.mileage_km for p in with_km],
                                                               [p.min_mm for p in with_km], 1))
        if km_slope < 0:
            result.mm_per_10000_km = round(-km_slope * 10000, 2)
            result.replace_km = int(round(max((REPLACE_MM - km_intercept) / km_slope, with_km[-1].mileage_km), -2))
    return result


def _current_points(inspection: Inspection, today: date) -> dict[str, WearPoint]:
    points = {}
    for t in inspection.tires:
        if t.tread and t.tread.min_depth_mm is not None:
            points[t.position] = WearPoint(day=today, min_mm=t.tread.min_depth_mm)
    return points


def forecast(plate: str, current: Inspection | None = None, today: date | None = None) -> list[WearForecast]:
    """Predicción por neumático con el historial guardado y, si se pasa, la inspección que se está haciendo ahora."""
    today = today or date.today()
    stored: dict[str, list[WearPoint]] = {p: [] for p in POSITIONS}
    for row in wear_repository.per_day(plate):
        stored[row["position"]].append(WearPoint(day=row["day"], min_mm=float(row["min_mm"]),
                                                 mileage_km=row["mileage_km"], demo=bool(row["demo"])))
    for position, point in (_current_points(current, today) if current else {}).items():
        stored[position].append(point)
    return [forecast_tire(p, stored[p]) for p in POSITIONS if stored[p]]


def dashboard(today: date | None = None) -> WorkshopDashboard:
    today = today or date.today()
    counts = wear_repository.week_counts(DASHBOARD_DAYS, REPLACE_MM)
    per_day = [(today - timedelta(days=n), counts["damages"].get(today - timedelta(days=n), 0))
               for n in range(DASHBOARD_DAYS - 1, -1, -1)]
    to_call = [(plate, f.position, f.replace_date, f.demo)
               for plate in wear_repository.plates_with_history()
               for f in forecast(plate, today=today)
               if f.replace_date and f.replace_date <= today + timedelta(days=CALL_WINDOW_DAYS)]
    return WorkshopDashboard(backend=wear_repository.backend(), cars_this_week=counts["cars"],
                             tires_to_change=counts["worn"], damages_per_day=per_day,
                             to_call=sorted(to_call, key=lambda row: row[2]))
