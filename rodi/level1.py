"""Level 1: decode a transcribed sidewall string like "205/55 R16 91V DOT XXXX 3423"."""
import re
from datetime import date

from rodi.schemas import TyreSpec
from rodi.tables import BRANDS, LOAD_INDEX_KG, SPEED_KMH

SIZE_RE = re.compile(
    r"(?<![\dA-Z])(P|LT|ST|T)?\s*(\d{3})\s*[/\\]\s*(\d{2})\s*[/\\-]?\s*(ZR|RF|R|D|B)?\s*(\d{2})([.,]5)?(C)?(?![\dA-Z])"
)
# Hyphenated sizes ("205-55-16", "205-55R16", "205-55-R16"): require second hyphen or construction letter
SIZE_HYPHEN_RE = re.compile(
    r"(?<![\dA-Z])(P|LT|ST|T)?\s*(\d{3})\s*-\s*(\d{2})\s*(?=-|ZR|RF|R|D|B)-?\s*(ZR|RF|R|D|B)?\s*(\d{2})([.,]5)?(C)?(?![\dA-Z])"
)
# Without slash ("205 55 R16", "20555R16", "T12580D17"): construction letter is mandatory
SIZE_NO_SLASH_RE = re.compile(
    r"(?<![\dA-Z])(P|LT|ST|T)?\s*(\d{3})\s*(\d{2})\s*(ZR|RF|R|D|B)\s*(\d{2})([.,]5)?(C)?(?![\dA-Z])"
)
# Speed letter must not be glued to digits ("R16" is a rim, not load 55 + speed R)
LOAD_SPEED_RE = re.compile(r"(?<!\d)(\d{2,3})(?:\s*/\s*(\d{2,3}))?\s*\(?\s*([A-Z])\s*\)?(?![A-Z0-9])")
DOT_RE = re.compile(r"(?<![A-Z])D[\s.]{0,2}[O0][\s.]{0,2}T(.*)", re.S)
FOUR_DIGITS_RE = re.compile(r"(?<![\d/])(\d{4})(?![\d/])")
# After "DOT": date glued to plant/option code ("XEX92619" -> 2619) or split ("34 23")
DOT_GLUED_RE = re.compile(r"(?<![\d/])\d(\d{4})(?![\d/])")
DOT_SPLIT_RE = re.compile(r"(?<![\d/])(\d{2})[ .-](\d{2})(?![\d/])")
THREE_DIGITS_RE = re.compile(r"(?<![\d/])(\d{3})(?![\d/])")


def _valid_size(prefix: str | None, width: int, aspect: int, rim: int) -> bool:
    if not (105 <= width <= 375 and 25 <= aspect <= 95 and 10 <= rim <= 26):
        return False
    return width % 10 == 5 or (prefix == "T" and width % 10 == 0)


def _find_size(t: str) -> re.Match | None:
    for rx in (SIZE_RE, SIZE_HYPHEN_RE, SIZE_NO_SLASH_RE):
        for m in rx.finditer(t):
            if _valid_size(m.group(1), int(m.group(2)), int(m.group(3)), int(m.group(5))):
                return m
    return None


def _normalize(text: str) -> str:
    t = text.upper().replace("\n", " ")
    t = t.replace("∕", "/").replace("|", " ")
    return re.sub(r"\s+", " ", t).strip()


def _valid_dot(code: str, today: date) -> tuple[int, int] | None:
    week, yy = int(code[:2]), int(code[2:])
    year = 2000 + yy
    if not 1 <= week <= 53 or year > today.year:
        return None
    if year == today.year and week > today.isocalendar()[1]:
        return None
    return week, year


def age_from_dot(week: int, year: int, today: date | None = None) -> float:
    today = today or date.today()
    made = date.fromisocalendar(year, min(week, 52), 1)
    return round((today - made).days / 365.25, 1)


def decode_tyre_text(text: str, today: date | None = None) -> TyreSpec:
    today = today or date.today()
    text = (text or "").replace("\ufeff", "").strip()
    spec = TyreSpec(raw_text=text)
    if not text or not text.strip():
        spec.notes.append("texto vacío")
        return spec
    t = _normalize(text)
    rest = t

    # Size: 205/55 R16 (or glued/hyphenated/no-slash variants)
    size = _find_size(t)
    if size:
        spec.prefix = size.group(1)
        spec.width_mm = int(size.group(2))
        spec.aspect_ratio = int(size.group(3))
        cons = size.group(4)
        spec.construction = cons or "R"
        if cons == "RF":
            spec.runflat = True
        spec.rim_in = int(size.group(5))
        if size.group(6):
            spec.notes.append(f"llanta de {spec.rim_in},5 pulgadas")
        if size.group(7):
            spec.commercial = True
        rest = t[size.end():]
        before = t[: size.start()]
    else:
        before = ""

    # Load index + speed symbol: 91V, 91/88T, 92(Y)
    for m in LOAD_SPEED_RE.finditer(rest + (" " + before if before else "")):
        load, dual, sym = int(m.group(1)), m.group(2), m.group(3)
        if load in LOAD_INDEX_KG and sym in SPEED_KMH:
            spec.load_index = load
            spec.load_kg = LOAD_INDEX_KG[load]
            if dual and int(dual) in LOAD_INDEX_KG:
                spec.load_index_dual = int(dual)
                spec.load_kg_dual = LOAD_INDEX_KG[int(dual)]
            spec.speed_symbol = sym
            spec.max_speed_kmh = SPEED_KMH[sym]
            if "(" + sym in m.group(0).replace(" ", ""):
                spec.notes.append(f"({sym}): velocidad máxima superior a {SPEED_KMH[sym]} km/h")
            break
    if spec.speed_symbol is None and spec.construction == "ZR":
        spec.notes.append("ZR: apto para más de 240 km/h")

    # DOT date: last 4-digit group after "DOT", otherwise the last valid 4-digit group
    dot = DOT_RE.search(t)
    search_zone = dot.group(1) if dot else before + " " + rest
    candidates = [c for c in FOUR_DIGITS_RE.findall(search_zone) if _valid_dot(c, today)]
    if not candidates and dot:
        loose = [(m.start(), m.group(1)) for m in DOT_GLUED_RE.finditer(search_zone)]
        loose += [(m.start(), m.group(1) + m.group(2)) for m in DOT_SPLIT_RE.finditer(search_zone)]
        candidates = [c for _, c in sorted(loose) if _valid_dot(c, today)]
    if candidates:
        week, year = _valid_dot(candidates[-1], today)
        spec.dot_week, spec.dot_year = week, year
        spec.age_years = age_from_dot(week, year, today)
        spec.age_status = "sustituir" if spec.age_years >= 10 else "revisar" if spec.age_years >= 6 else "ok"
    elif dot and THREE_DIGITS_RE.search(dot.group(1)):
        spec.notes.append("DOT de 3 dígitos: neumático fabricado antes del año 2000")

    # Flags
    spec.extra_load = bool(re.search(r"\bXL\b|\bEXTRA LOAD\b|\bREINF(ORCED)?\b", t)) or None
    spec.winter = bool(re.search(r"M\s*\+\s*S|\bM/S\b|\bMS\b|3PMSF|\bSNOW\b", t)) or None
    if re.search(r"RUN\s*FLAT|\bRFT\b|\bSSR\b|\bZP\b|\bROF\b|\bDSST\b|\bEMT\b", t):
        spec.runflat = True

    # Brand
    for b in sorted(BRANDS, key=len, reverse=True):
        if re.search(r"\b" + re.escape(b.upper()) + r"\b", t):
            spec.brand = b
            break

    core = [spec.width_mm, spec.aspect_ratio, spec.rim_in, spec.load_index, spec.speed_symbol, spec.dot_year]
    spec.confidence = round(sum(v is not None for v in core) / len(core), 2)
    return spec


def explain(spec: TyreSpec) -> list[str]:
    """Human readable lines in Spanish, like the Rodi slide."""
    out = []
    if spec.width_mm:
        out.append(f"Anchura: {spec.width_mm} mm")
    if spec.aspect_ratio:
        out.append(f"Perfil: altura del flanco {spec.aspect_ratio} % de la anchura")
    if spec.construction:
        names = {"R": "radial", "ZR": "radial, alta velocidad", "RF": "radial run-flat", "D": "diagonal", "B": "diagonal cinturada"}
        out.append(f"Construcción: {names.get(spec.construction, spec.construction)}")
    if spec.rim_in:
        out.append(f"Llanta: {spec.rim_in} pulgadas de diámetro")
    if spec.commercial:
        out.append("C: neumático comercial (furgoneta)")
    if spec.load_index:
        out.append(f"Índice de carga {spec.load_index}: {spec.load_kg} kg por neumático")
    if spec.load_index_dual:
        out.append(f"Montaje en pareja (índice {spec.load_index_dual}): {spec.load_kg_dual} kg por neumático")
    if spec.speed_symbol:
        out.append(f"Velocidad máxima {spec.speed_symbol}: {spec.max_speed_kmh} km/h")
    if spec.dot_year:
        out.append(f"Fecha (DOT): semana {spec.dot_week} de {spec.dot_year}, {spec.age_years} años")
    return out
