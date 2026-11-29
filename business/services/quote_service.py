"""Presupuesto orientativo a partir de las acciones recomendadas, con el porqué de cada línea."""
from collections import Counter

from business.domain.models import Inspection, QuoteLine, TireResult
from persistence.repositories import price_repository

# Precios orientativos por medida de llanta (13" a 22" + fórmula si superior): se usan si falta en BD o no responde
FALLBACK_PRICES = {
    "tire_replace_13": 65.0,
    "tire_replace_14": 70.0,
    "tire_replace_15": 75.0,
    "tire_replace_16": 95.0,
    "tire_replace_17": 120.0,
    "tire_replace_18": 150.0,
    "tire_replace_19": 175.0,
    "tire_replace_20": 205.0,
    "tire_replace_21": 235.0,
    "tire_replace_22": 260.0,
    "alignment": 45.0,
    "pressure_check": 0.0,
    "scratch_polish": 60.0,
}
FALLBACK_LABELS = {
    "alignment": "Alineación",
    "pressure_check": "Revisión de presión",
    "scratch_polish": "Pulido de rozadura",
}

POSITION_ES = {"FL": "delantera izq.", "FR": "delantera dcha.", "RL": "trasera izq.", "RR": "trasera dcha."}


def _mm(v: float | None) -> str:
    return "—" if v is None else f"{v:.1f}".replace(".", ",")


def _fallback_info(code: str) -> dict:
    if code in FALLBACK_PRICES:
        label = FALLBACK_LABELS.get(
            code, f'Neumático {code.rsplit("_", 1)[-1]}"' if code.startswith("tire_replace_") else code
        )
        return {"price": FALLBACK_PRICES[code], "label": label}
    if code.startswith("tire_replace_"):
        suffix = code.rsplit("_", 1)[-1]
        if suffix.isdigit():
            rim = int(suffix)
            price = 260.0 + (rim - 22) * 30.0 if rim > 22 else max(50.0, 65.0 - (13 - rim) * 5.0)
            return {"price": price, "label": f'Neumático {rim}"'}
    return {"price": 0.0, "label": FALLBACK_LABELS.get(code)}


def _tire_part(t: TireResult) -> str:
    pos = POSITION_ES[t.position]
    if t.tread and t.tread.min_depth_mm is not None:
        return f"{pos} {_mm(t.tread.min_depth_mm)} mm"
    if t.sidewall and t.sidewall.dot and t.sidewall.dot.age_years is not None:
        return f"{pos} ({int(t.sidewall.dot.age_years)} años)"
    return pos


def reason_for(code: str, tires: list[TireResult]) -> str:
    """El porqué en una frase, con las medidas reales. Lo leen recepción y el cliente."""
    involved = [t for t in tires if code in t.recommended_actions]
    if code.startswith("tire_replace"):
        parts = [_tire_part(t) for t in involved]
        illegal = any("below_legal_min" in t.reasons for t in involved)
        worn = any("below_3mm" in t.reasons for t in involved)
        age_10y = any("age_10y" in t.reasons for t in involved)
        old = any("old_tire" in t.reasons for t in involved)
        if illegal:
            why = "por debajo del mínimo legal de 1,6 mm"
            if age_10y:
                why += "; además el neumático tiene más de 10 años (DOT caducado)"
            elif old:
                why += "; además el neumático tiene más de 6 años"
        elif worn:
            why = "por debajo de 3 mm se recomienda cambiar"
            if age_10y:
                why += "; además el neumático tiene más de 10 años (DOT caducado)"
            elif old:
                why += "; además el neumático tiene más de 6 años"
        else:
            why = "neumático con más de 10 años (DOT caducado): se recomienda sustituir"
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
        prices = {}
    lines = []
    for code, qty in codes.items():
        info = prices.get(code) or _fallback_info(code)
        action = "replace" if code.startswith("tire_replace") else "service"
        lines.append(QuoteLine(action=action, price_code=code, quantity=qty,
                               unit_price_eur=info.get("price", 0.0), label=info.get("label"),
                               reason=reason_for(code, inspection.tires)))
    return lines
