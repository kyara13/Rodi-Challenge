"""Level 4: customer report. Rules decide everything; text is plain Spanish for the customer."""
from datetime import datetime

from rodi.schemas import POSITION_NAMES, TreadDepth, TyreReport, TyreResult, TyreSpec

LEGAL_MIN_MM = 1.6
WEAR_TOLERANCE_MM = 0.8
# Rule of thumb used only for an approximate estimate (8 mm new -> 1.6 mm in ~40,000 km)
KM_PER_MM = 6000

AXLES = {"delantero": ("DI", "DD"), "trasero": ("TI", "TD")}
STATUS_ORDER = {"ilegal": 0, "cambiar": 1, "planificar": 2, "correcto": 3}


def status_for(depth_mm: float | None) -> str | None:
    if depth_mm is None:
        return None
    if depth_mm < LEGAL_MIN_MM:
        return "ilegal"
    if depth_mm < 3.0:
        return "cambiar"
    if depth_mm < 4.0:
        return "planificar"
    return "correcto"


def wear_pattern(t: TreadDepth | None) -> str | None:
    """The shape of the wear tells the cause (2-zone inner/outer or 3-zone with center)."""
    if t is None or t.inner_mm is None or t.outer_mm is None:
        return None
    i, c, o = t.inner_mm, t.center_mm, t.outer_mm
    if o - i > WEAR_TOLERANCE_MM:
        return (
            "Desgaste interior (revisar alineación / caída)"
            if c is None
            else "Desgaste en el lado interior: posible problema de alineación (caída o convergencia)"
        )
    if i - o > WEAR_TOLERANCE_MM:
        return (
            "Desgaste exterior (revisar alineación / caída)"
            if c is None
            else "Desgaste en el lado exterior: posible problema de alineación (caída o convergencia)"
        )
    if c is not None:
        edges = (i + o) / 2
        if edges - c > WEAR_TOLERANCE_MM:
            return "Desgaste en el centro: posible presión de inflado demasiado alta"
        if c - edges > WEAR_TOLERANCE_MM:
            return "Desgaste en ambos hombros: posible presión de inflado demasiado baja"
    return "Desgaste uniforme"


def remaining_km(t: TreadDepth | None) -> int | None:
    m = t.min_mm() if t else None
    if m is None:
        return None
    return int(max(0.0, m - LEGAL_MIN_MM) * KM_PER_MM // 500 * 500)


def _size(s: TyreSpec | None) -> str | None:
    if not s or s.width_mm is None or s.aspect_ratio is None or s.rim_in is None:
        return None
    return f"{s.width_mm}/{s.aspect_ratio} R{s.rim_in}"


def build_report(tyres: list[TyreResult]) -> TyreReport:
    by_pos: dict[str, TyreResult] = {}
    for t in tyres:
        t = t.model_copy(deep=True)
        t.status = t.status or status_for(t.tread.min_mm() if t.tread else None)
        t.wear_pattern = wear_pattern(t.tread)
        t.remaining_km_estimate = remaining_km(t.tread)
        by_pos[t.position] = t

    recs: list[str] = []
    urgent: list[str] = []

    for axle, positions in AXLES.items():
        pair = [by_pos[p] for p in positions if p in by_pos]
        statuses = [p.status for p in pair if p.status]
        if not statuses:
            continue
        worst = min(statuses, key=STATUS_ORDER.get)
        if worst == "ilegal":
            urgent.append(f"Cambiar el eje {axle} de inmediato: hay un neumático por debajo del mínimo legal de 1,6 mm")
        elif worst == "cambiar":
            recs.append(f"Cambiar el eje {axle}: queda poco dibujo (menos de 3 mm)")
        elif worst == "planificar":
            recs.append(f"Planificar el cambio del eje {axle} en los próximos meses")
        depths = [p.tread.min_mm() for p in pair if p.tread and p.tread.min_mm() is not None]
        if len(depths) == 2 and abs(depths[0] - depths[1]) > 1.5:
            recs.append(f"Diferencia de desgaste entre los dos neumáticos del eje {axle}: revisar alineación y suspensión")
        sizes = {_size(p.spec) for p in pair if _size(p.spec)}
        if len(sizes) > 1:
            urgent.append(f"Medidas distintas en el eje {axle} ({', '.join(sorted(sizes))}): deben ser iguales")

    for pos, t in by_pos.items():
        name = POSITION_NAMES[pos].lower()
        if t.wear_pattern and t.wear_pattern != "Desgaste uniforme":
            recs.append(f"{POSITION_NAMES[pos]}: {t.wear_pattern.lower()}")
        age = t.spec.age_years if t.spec else None
        if age is not None and age >= 10:
            urgent.append(f"Neumático {name} con {int(age)} años: sustituir por antigüedad aunque tenga dibujo")
        elif age is not None and age >= 6:
            recs.append(f"Neumático {name} con {int(age)} años: la goma envejece, revisar grietas y valorar sustituirlo")

    all_recs = urgent + recs
    statuses = [t.status for t in by_pos.values() if t.status]
    if not statuses:
        summary = "No se ha podido medir el dibujo de los neumáticos."
    elif urgent:
        summary = "Hay que actuar ya: algún neumático no es seguro o no cumple la normativa."
    elif any(s == "cambiar" for s in statuses):
        summary = "Recomendamos cambiar neumáticos pronto: el dibujo está cerca del límite."
    elif any(s == "planificar" for s in statuses):
        summary = "Los neumáticos están bien por ahora; conviene planificar el cambio."
    else:
        summary = "Los neumáticos están en buen estado."
    if not all_recs and statuses:
        all_recs.append("Sin acciones necesarias. Revisar de nuevo en la próxima visita.")

    order = ["DI", "DD", "TI", "TD"]
    return TyreReport(
        tyres=[by_pos[p] for p in order if p in by_pos],
        recommendations=all_recs,
        summary=summary,
        generated_at=datetime.now().strftime("%d/%m/%Y %H:%M"),
    )
