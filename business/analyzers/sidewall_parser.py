"""Nivel 1: interpretar el texto del flanco ("205/55 R16 91V DOT 3423")."""
import re
from datetime import date

from business.domain.models import DotDate, Sidewall

# Tablas parciales: completar
LOAD_INDEX_KG = {80: 450, 82: 475, 84: 500, 86: 530, 88: 560, 91: 615, 94: 670, 95: 690, 97: 730, 100: 800}
SPEED_KMH = {"Q": 160, "R": 170, "S": 180, "T": 190, "H": 210, "V": 240, "W": 270, "Y": 300}

SIZE_RE = re.compile(r"(\d{3})\s*/\s*(\d{2})\s*(Z?R)\s*(\d{2})\s*(\d{2,3})\s*([A-Z])")
DOT_RE = re.compile(r"DOT.*?(\d{2})(\d{2})\b")


def parse(text: str) -> Sidewall:
    result = Sidewall(raw_text=text)
    found = 0
    m = SIZE_RE.search(text.upper())
    if m:
        width, ratio, constr, rim, load, speed = m.groups()
        result.width_mm, result.aspect_ratio = int(width), int(ratio)
        result.construction, result.rim_inches = constr, int(rim)
        result.load_index, result.speed_rating = int(load), speed
        result.load_kg = LOAD_INDEX_KG.get(int(load))
        result.speed_kmh = SPEED_KMH.get(speed)
        found += 1
    d = DOT_RE.search(text.upper())
    if d:
        week, yy = int(d.group(1)), int(d.group(2))
        year = 2000 + yy
        result.dot = DotDate(week=week, year=year, age_years=date.today().year - year)
        found += 1
    result.confidence = found / 2
    return result
