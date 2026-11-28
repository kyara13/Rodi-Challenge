"""Presupuesto orientativo a partir de las acciones recomendadas, con el porqué de cada línea."""
from collections import Counter

from business.domain.models import Inspection, QuoteLine, TireResult
from persistence.repositories import price_repository

# Mismos precios orientativos que persistence/sql/seed.sql: se usan solo si la base de datos no responde
FALLBACK_PRICES = {
    "tire_replace_15": 75.0, "tire_replace_16": 95.0, "tire_replace_17": 120.0, "tire_replace_18": 150.0,
    "alignment": 45.0, "pressure_check": 0.0, "scratch_polish": 60.0,
}
FALLBACK_LABELS = {"alignment": "Alineación", "pressure_check": "Revisión de presión"}

POSITION_ES = {"FL": "delantera izq.", "FR": "delantera dcha.", "RL": "trasera izq.", "RR": "trasera dcha."}


def _mm(v: float | None) -> str:
    return "—" if v is None else f"{v:.1f}".replace(".", ",")


def reason_for(code: str, tires: list[TireResult]) -> str:
    """El porqué en una frase, con las medidas reales. Lo leen recepción y el cliente."""
    involved = [t for t in tires if code in t.recommended_actions]
    if code.startswith("tire_replace"):
        parts = [f"{POSITION_ES[t.position]} {_mm(t.tread.min_depth_mm if t.tread else None)} mm" for t in involved]
        illegal = any("below_legal_min" in t.reasons for t in involved)
        old = any("old_tire" in t.reasons for t in involved)
        why = "por debajo del mínimo legal de 1,6 mm" if illegal else "por debajo de 3 mm se recomienda cambiar"
        if old and not illegal:
            why += "; además el neumático tiene más de 6 años"
        text = f"{', '.join(parts)}: {why}."
        return text[0].upper() + text[1:]
    if code == "alignment":
        wear = next((t.wear_explanation for t in involved if t.wear_explanation), None)
        where = ", ".join(POSITION_ES[t.position] for t in involved)
        return f"{wear or 'Desgaste irregular'} ({where}). Sin alinear, las ruedas nuevas se gastarían igual."
    if code == "pressure_check":
        wear = next((t.wear_explanation for t in involved if t.wear_explanation), None)
        return f"{wear or 'Desgaste en centro u hombros'}: revisar la presión de inflado."
    return ""


def build_quote(inspection: Inspection) -> list[QuoteLine]:
    codes = Counter(code for t in inspection.tires for code in t.recommended_actions)
    # La alineación y la presión se hacen una vez por coche, no por rueda
    for once in ("alignment", "pressure_check"):
        if once in codes:
            codes[once] = 1
    try:
        prices = price_repository.get_prices(list(codes), inspection.client_language)
    except Exception:
        # sin base de datos: precios orientativos locales, para que la demo no se pare
        prices = {c: {"price": FALLBACK_PRICES[c],
                      "label": FALLBACK_LABELS.get(c, f'Neumático {c.rsplit("_", 1)[-1]}"')}
                  for c in codes if c in FALLBACK_PRICES}
    lines = []
    for code, qty in codes.items():
        info = prices.get(code, {})
        action = "replace" if code.startswith("tire_replace") else "service"
        lines.append(QuoteLine(action=action, price_code=code, quantity=qty,
                               unit_price_eur=info.get("price", 0.0), label=info.get("label"),
                               reason=reason_for(code, inspection.tires)))
    return lines
