"""Reglas de negocio de neumáticos. Umbrales en un solo sitio para ajustarlos fácil."""
from rodi import level4
from rodi.schemas import TreadDepth as RodiTreadDepth

from business.domain.models import Sidewall, TireResult, TireStatus, Tread

LEGAL_MIN_MM = 1.6     # mínimo legal UE
REPLACE_MM = 3.0       # recomendación de cambio
WATCH_MM = 4.0
MAX_AGE_YEARS = 6      # TODO: confirmar criterio con el equipo de Rodi

WEAR_TOLERANCE_MM = 0.8  # diferencia entre zonas para considerar desgaste irregular


def wear_pattern(tread: Tread) -> str | None:
    d = tread.depth_mm
    if d.inner is None or d.outer is None:
        return None
    if d.center is not None:
        edges = (d.inner + d.outer) / 2
        if d.center - edges > WEAR_TOLERANCE_MM:
            return "edges"      # bordes gastados → presión baja
        if edges - d.center > WEAR_TOLERANCE_MM:
            return "center"     # centro gastado → presión alta
    if d.outer - d.inner > WEAR_TOLERANCE_MM:
        return "inner"      # → alineación
    if d.inner - d.outer > WEAR_TOLERANCE_MM:
        return "outer"      # → alineación
    return "even"


def evaluate(result: TireResult) -> TireResult:
    reasons: list[str] = []
    actions: list[str] = []
    status: TireStatus = "ok"

    tread = result.tread
    if tread and tread.min_depth_mm is not None:
        if tread.min_depth_mm < LEGAL_MIN_MM:
            status, reasons = "replace", reasons + ["below_legal_min"]
        elif tread.min_depth_mm < REPLACE_MM:
            status, reasons = "replace", reasons + ["below_3mm"]
        elif tread.min_depth_mm < WATCH_MM:
            status, reasons = "watch", reasons + ["below_4mm"]
        tread.wear_pattern = wear_pattern(tread)
        if tread.wear_pattern in ("inner", "outer"):
            reasons.append(f"uneven_wear_{tread.wear_pattern}")
            actions.append("alignment")
        elif tread.wear_pattern in ("edges", "center"):
            reasons.append(f"pressure_{tread.wear_pattern}")
            actions.append("pressure_check")

    sidewall: Sidewall | None = result.sidewall
    if sidewall and sidewall.dot and sidewall.dot.age_years >= MAX_AGE_YEARS:
        reasons.append("old_tire")
        status = "replace" if status == "replace" else "watch"

    if status == "replace" and sidewall and sidewall.rim_inches:
        actions.insert(0, f"tire_replace_{sidewall.rim_inches}")

    # Texto del desgaste y km aproximados hasta 1,6 mm (rodi.level4)
    if tread:
        d = tread.depth_mm
        rt = RodiTreadDepth(inner_mm=d.inner, center_mm=d.center, outer_mm=d.outer)
        result.wear_explanation = level4.wear_pattern(rt)
        result.remaining_km_estimate = level4.remaining_km(rt)

    result.status, result.reasons, result.recommended_actions = status, reasons, actions
    return result
