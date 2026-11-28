"""Level 5: inspect a complete vehicle walk-around video for exterior damage."""
import math
import re
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from rodi import frames, vlm
from rodi.schemas import Damage, VehicleCheckin

EXHAUSTIVE_PROMPT = """List EVERY visible imperfection, including minor ones (picotazos, rayadas finas,
rozaduras, abolladuras leves, faros opacos, pintura descolorida); a used car typically has
3-10; include uncertain ones with status pendiente instead of leaving them out.
Include scratches (rayadas), dents (abolladuras), stone chips (picotazos), impacts (golpes),
cracks (grietas), missing parts (piezas que faltan), sun-burnt paint (pintura quemada),
cloudy headlights (faros opacos), and scratched rims (llantas rascadas). Do not omit small
or uncertain items. Uncertain items must have status \"pendiente\"; use \"confirmado\" only
for clear damage.

Severity calibration based on the workshop labels:
- Visible scratches or scuffs that a customer would notice: \"media\" or \"media-alta\"; use
  \"media-alta\" for a clear, prominent scratch and \"media\" for a smaller visible one.
- Clusters of chipped paint: \"media\".
- Dents, cracks, or displaced/loose parts: \"alta\".
- Tiny uncertain marks: \"baja\" and status \"pendiente\".

Reflections, water drops, dirt, and body design lines are NOT damage. Do not report them as
damage. If it is uncertain whether a mark is real damage, report it as pendiente rather than
leaving it out or asserting that it is confirmed."""

PROMPT = f"""You are preparing a Spanish-language vehicle check-in from a complete 360-degree
walk-around video. Inspect the WHOLE video, carefully reviewing every exterior area and the
entire duration. {EXHAUSTIVE_PROMPT}

Return the vehicle plate, vehicle model and colour when visible. For every damage, return a
concise Spanish description and its zone in Spanish, using workshop wording like
\"Paragolpes delantero, esquina izquierda\". Include severity exactly as one of \"alta\",
\"media-alta\", \"media\", \"media-baja\", or \"baja\", and t_start/t_end as seconds in the
video. Assign distinct integer IDs; they will be normalized later."""

FRAME_WINDOW_PROMPT = f"""Inspect these consecutive sampled frames from a vehicle walk-around video. Find every
visible imperfection in these frames; include an item even if it appears in only one frame.
{EXHAUSTIVE_PROMPT}

The sampled frame timestamps (seconds) are: {{timestamps}}. For each damage, t_start and t_end
MUST each be one of those exact timestamps: use the earliest sampled frame where it is visible
and the latest sampled frame where it is visible (use the same time for both if visible in
only one frame). Return every damage as a Spanish zone and concise Spanish description, with
severity exactly \"alta\", \"media-alta\", \"media\", \"media-baja\", or \"baja\" and an
integer id. Return status \"pendiente\" for uncertain marks and \"confirmado\" only when clear.
Do not treat reflections, water drops, dirt, or body design lines as damage."""

CONFIRMATION_PROMPT = """You are verifying one candidate exterior damage from a workshop walk-around video.
Inspect the supplied saved frame closely, focusing on this candidate:
- Damage ID: {damage_id}
- Zone: {zone}
- Candidate description: {description}
- Video time: {t_start:.2f}-{t_end:.2f} seconds

Decide whether actual physical damage is clearly visible at this zone. Return answer exactly
one of: \"yes\", \"no\", \"reflection\", \"dirt\", or \"uncertain\". Use \"yes\" only
when the frame clearly shows real damage; reflections, water, dirt, shadows, and body design
lines are not damage. Use \"reflection\" or \"dirt\" when that explains the candidate.

Return bbox as [ymin, xmin, ymax, xmax] integers from 0 to 1000 relative to the full frame
(origin top-left), tightly enclosing the visible or suspected damage. If you are not
sure there is damage, still return the bbox of the area that best matches the described zone.
Set bbox to null only if no plausible area can be located in the frame. Return only the
structured response."""

_SEVERITY_RANK = {"baja": 0, "media-baja": 1, "media": 2, "media-alta": 3, "alta": 4}
_ZONE_ALIASES = {
    "front": {"delantero", "delantera", "delanteros", "delanteras", "frontal"},
    "rear": {"trasero", "trasera", "traseros", "traseras"},
    "left": {"izquierda", "izquierdo", "izquierdas", "izquierdos", "izq", "izdo"},
    "right": {"derecha", "derecho", "derechas", "derechos", "dcha", "dcho"},
    "door": {"puerta", "puertas"},
    "bumper": {"paragolpes", "parachoques"},
    "wing": {"aleta", "aletas"},
    "hood": {"capo"},
    "roof": {"techo"},
    "rim": {"llanta", "llantas", "rueda", "ruedas"},
    "headlight": {"faro", "faros", "optica", "opticas"},
    "mirror": {"retrovisor", "retrovisores"},
    "tailgate": {"porton"},
}
_PART_KEYWORDS = {"door", "bumper", "wing", "hood", "roof", "rim", "headlight", "mirror", "tailgate"}


class DamageBatch(BaseModel):
    """List of damage records returned by a single frame window."""

    damages: list[Damage] = Field(default_factory=list)


class DamageConfirmation(BaseModel):
    """Visual confirmation and normalized bounding box for one candidate damage."""

    answer: Literal["yes", "no", "reflection", "dirt", "uncertain"]
    bbox: list[float] | None = None


def _plain(text: str) -> str:
    normalized = unicodedata.normalize("NFKD", text.casefold())
    return "".join(c for c in normalized if not unicodedata.combining(c))


def _zone_key(zone: str) -> str:
    return " ".join(re.findall(r"[a-z0-9]+", _plain(zone)))


def _zone_keywords(zone: str) -> set[str]:
    words = set(re.findall(r"[a-z]+", _plain(zone)))
    return {keyword for keyword, variants in _ZONE_ALIASES.items() if words & variants}


def _same_zone(first: str, second: str) -> bool:
    a, b = _zone_keywords(first), _zone_keywords(second)
    if not (a & b):
        return False
    if ("front" in a and "rear" in b) or ("rear" in a and "front" in b):
        return False
    if ("left" in a and "right" in b) or ("right" in a and "left" in b):
        return False
    a_parts, b_parts = a & _PART_KEYWORDS, b & _PART_KEYWORDS
    return not (a_parts and b_parts and not (a_parts & b_parts))


def _time_gap(first: Damage, second: Damage) -> float:
    if first.t_end < second.t_start:
        return second.t_start - first.t_end
    if second.t_end < first.t_start:
        return first.t_start - second.t_end
    return 0.0


def _description_detail(description: str) -> tuple[int, int]:
    words = re.findall(r"[\wáéíóúñ]+", description.casefold())
    return len(set(words)), len(description.strip())


def merge_duplicate_damages(damages: list[Damage]) -> list[Damage]:
    """Merge semantically matching zones within three seconds and renumber records."""
    count = len(damages)
    parents = list(range(count))

    def find(index: int) -> int:
        while parents[index] != index:
            parents[index] = parents[parents[index]]
            index = parents[index]
        return index

    def union(first: int, second: int) -> None:
        root_a, root_b = find(first), find(second)
        if root_a != root_b:
            parents[root_b] = root_a

    for first in range(count):
        for second in range(first + 1, count):
            if _same_zone(damages[first].zone, damages[second].zone) and _time_gap(
                damages[first], damages[second]
            ) <= 3.0:
                union(first, second)

    groups: dict[int, list[Damage]] = {}
    for index, damage in enumerate(damages):
        groups.setdefault(find(index), []).append(damage)

    merged: list[Damage] = []
    for group in groups.values():
        most_detailed = max(group, key=lambda d: _description_detail(d.description))
        zone_detail = max(group, key=lambda d: (len(_zone_key(d.zone).split()), len(d.zone)))
        result = most_detailed.model_copy(deep=True)
        result.zone = zone_detail.zone
        result.t_start = min(d.t_start for d in group)
        result.t_end = max(d.t_end for d in group)
        result.severity = max(group, key=lambda d: _SEVERITY_RANK[d.severity]).severity
        result.status = "pendiente" if any(d.status == "pendiente" for d in group) else "confirmado"
        result.bbox = next((d.bbox for d in group if d.bbox is not None), None)
        result.frame_path = None
        merged.append(result)

    merged.sort(key=lambda d: (d.t_start, d.t_end, _zone_key(d.zone)))
    for identifier, damage in enumerate(merged, 1):
        damage.id = identifier
    return merged


def _snap_to_window_time(value: float, timestamps: list[float]) -> float:
    return min(timestamps, key=lambda timestamp: abs(timestamp - value))


def _window_damages(response, timestamps: list[float]) -> list[Damage]:
    batch = DamageBatch.model_validate(response)
    damages = []
    for damage in batch.damages:
        start = _snap_to_window_time(damage.t_start, timestamps)
        end = _snap_to_window_time(damage.t_end, timestamps)
        damage.t_start, damage.t_end = min(start, end), max(start, end)
        damages.append(damage)
    return damages


def _normalized_bbox(bbox: list[float] | None) -> list[float] | None:
    """Return [x, y, w, h] in 0-1. Accepts Gemini's native [ymin, xmin, ymax, xmax] on a
    0-1000 scale (what the prompt asks for) and plain normalized [x, y, w, h]."""
    if bbox is None or len(bbox) != 4:
        return None
    values = [float(value) for value in bbox]
    if not all(math.isfinite(value) and value >= 0 for value in values):
        return None
    if max(values) > 1:
        if max(values) > 1000:
            return None
        ymin, xmin, ymax, xmax = (value / 1000 for value in values)
        x, y, width, height = xmin, ymin, xmax - xmin, ymax - ymin
    else:
        x, y, width, height = values
    if width <= 0 or height <= 0 or x + width > 1.001 or y + height > 1.001:
        return None
    return [x, y, width, height]


def _confirm_damage(damage: Damage, out_dir: str | Path) -> tuple[Damage | None, str | None]:
    frame_path = Path(out_dir) / f"damage_{damage.id}.jpg"
    prompt = CONFIRMATION_PROMPT.format(
        damage_id=damage.id,
        zone=damage.zone,
        description=damage.description,
        t_start=damage.t_start,
        t_end=damage.t_end,
    )
    try:
        response = vlm.ask_images(prompt, [str(frame_path)], schema=DamageConfirmation)
        confirmation = DamageConfirmation.model_validate(response)
    except Exception as error:
        damage.status = "pendiente"
        damage.bbox = None
        return damage, f"No se pudo confirmar el desperfecto {damage.id}: {error}"

    damage.bbox = _normalized_bbox(confirmation.bbox)
    if confirmation.answer in {"reflection", "dirt"}:
        return None, None
    damage.status = "confirmado" if confirmation.answer == "yes" else "pendiente"
    damage.frame_path = str(frame_path)
    return damage, None


def inspect_video(video_path: str, out_dir: str | Path) -> VehicleCheckin:
    """Inspect, merge and visually confirm candidate exterior damages."""
    try:
        checkin = VehicleCheckin.model_validate(vlm.ask_video(PROMPT, video_path, schema=VehicleCheckin))
    except Exception as error:  # the frame-window pass below can still find the damage
        checkin = VehicleCheckin(notes=[f"Análisis del vídeo completo no disponible: {error}"])
    damages = list(checkin.damages)

    try:
        windows = frames.extract_video_windows(video_path, sample_fps=1.0, window_size=6)
    except Exception as error:
        checkin.notes.append(f"No se pudieron analizar fotogramas: {error}")
        windows = []

    def inspect_window(window):
        timestamps, images = window
        timestamp_text = ", ".join(f"{timestamp:.3f}" for timestamp in timestamps)
        prompt = FRAME_WINDOW_PROMPT.format(timestamps=timestamp_text)
        try:
            response = vlm.ask_images(prompt, images, schema=DamageBatch)
            return _window_damages(response, timestamps), None
        except Exception as error:
            return [], f"Error analizando fotogramas {timestamps[0]:.1f}-{timestamps[-1]:.1f}s: {error}"

    with ThreadPoolExecutor(max_workers=4) as executor:
        window_results = list(executor.map(inspect_window, windows))
    for window_damages, note in window_results:
        damages.extend(window_damages)
        if note:
            checkin.notes.append(note)

    if not damages and not windows:
        raise RuntimeError("; ".join(checkin.notes) or "no se pudo analizar el vídeo")
    checkin.damages = merge_duplicate_damages(damages)
    try:
        frames.save_damage_frames(video_path, checkin.damages, out_dir)
    except Exception as error:
        checkin.notes.append(f"No se pudieron guardar todas las fotos de los desperfectos: {error}")

    def confirm(damage: Damage):
        return _confirm_damage(damage, out_dir)

    with ThreadPoolExecutor(max_workers=4) as executor:
        confirmation_results = list(executor.map(confirm, checkin.damages))

    checkin.damages = []
    for damage, note in confirmation_results:
        if damage is not None:
            checkin.damages.append(damage)
        if note:
            checkin.notes.append(note)
    # Discarded candidates leave gaps (1, 3, 4...), so number the sheet 1..n again.
    for number, damage in enumerate(checkin.damages, start=1):
        damage.id = number
    return checkin
