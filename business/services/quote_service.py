"""Presupuesto orientativo a partir de las acciones recomendadas."""
from collections import Counter

from business.domain.models import Inspection, QuoteLine
from persistence.repositories import price_repository


def build_quote(inspection: Inspection) -> list[QuoteLine]:
    codes = Counter(code for t in inspection.tires for code in t.recommended_actions)
    # La alineación se hace una vez por coche, no por rueda
    if "alignment" in codes:
        codes["alignment"] = 1
    prices = price_repository.get_prices(list(codes))
    lines = []
    for code, qty in codes.items():
        if code in prices:
            action = "replace" if code.startswith("tire_replace") else "service"
            lines.append(QuoteLine(action=action, price_code=code, quantity=qty, unit_price_eur=prices[code]))
    return lines
