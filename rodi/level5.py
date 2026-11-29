"""Level 5: inspect a complete vehicle walk-around video for exterior damage."""
import math
import os
import re
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from rodi import frames, vlm
from rodi.schemas import Damage, VehicleCheckin

_DEFAULT_ASK_IMAGES = vlm.ask_images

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

# Settings (.env). Defaults keep the old behaviour where nothing is set.
VIDEO_MODEL = os.getenv("GEMINI_MODEL_VIDEO") or None      # stronger model only for the video, e.g. gemini-3.8-flash
SAMPLE_FPS = float(os.getenv("L5_SAMPLE_FPS", "1.0"))      # frames per second for the window pass
WINDOW_SIZE = 6
WINDOW_OVERLAP = int(os.getenv("L5_WINDOW_OVERLAP", "1"))  # frames shared by consecutive windows
FRAME_MAX_SIDE = int(os.getenv("L5_FRAME_MAX_SIDE", "1600"))  # frames cut from the original video, not the 1280 px copy
DROP_REJECTED = os.getenv("L5_DROP_REJECTED", "0") == "1"  # drop damages the confirmation answers "no" for
MERGE_GAP_S = 2.0                                           # two finds of one damage are at most this far apart
# Parts seen during the whole walk-around (from every side): one damage there can appear at any time
WHOLE_VIDEO_PARTS = {"roof", "hood", "glass"}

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
    "taillight": {"piloto", "pilotos"},
    "mirror": {"retrovisor", "retrovisores"},
    "tailgate": {"porton", "maletero", "baul"},
    "glass": {"luna", "parabrisas", "cristal", "cristales", "ventanilla", "ventanillas", "luneta"},
    "sill": {"estribo", "estribos", "talonera", "taloneras", "faldon", "faldones", "bajos"},
    "pillar": {"pilar", "montante", "montantes"},
    "handle": {"maneta", "manilla", "tirador"},
    "grille": {"rejilla", "calandra", "parrilla"},
    "hubcap": {"tapacubos", "embellecedor"},
}
_PART_KEYWORDS = {"door", "bumper", "wing", "hood", "roof", "rim", "headlight", "taillight", "mirror", "tailgate",
                  "glass", "sill", "pillar", "handle", "grille", "hubcap"}
# Damage type from the description. Different known types on one part are different damages.
_DAMAGE_TYPES = {
    "scratch": ("ray", "arañaz", "aranaz", "rozad", "roce", "rasc", "raspon", "rasgu"),
    "dent": ("abollad", "bollo", "hundid", "deform"),
    "impact": ("golpe", "impacto"),
    "chip": ("picotaz", "picad", "desconch", "saltad"),
    "crack": ("griet", "fisur", "rotur", "roto", "rota", "partid"),
    "missing": ("falta", "ausente", "sin tapacubos"),  # not "perdid": "pérdida de pintura" is paint damage
    "paint": ("quemad", "descolor", "decolor", "oxid", "barniz"),
    "haze": ("opac", "amarill", "matizad"),
}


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
    """Same place on the car. Both must name the same part (door, bumper...); a zone with no
    part ("Lateral izquierdo") only matches the exact same wording. Sides and ends must not clash."""
    a, b = _zone_keywords(first), _zone_keywords(second)
    if ("front" in a and "rear" in b) or ("rear" in a and "front" in b):
        return False
    if ("left" in a and "right" in b) or ("right" in a and "left" in b):
        return False
    a_parts, b_parts = a & _PART_KEYWORDS, b & _PART_KEYWORDS
    if a_parts and b_parts:
        return bool(a_parts & b_parts)
    return _zone_key(first) == _zone_key(second)


def _seen_all_video(first: Damage, second: Damage) -> bool:
    """Roof, bonnet, windscreen: both name the same one of these parts and no side clashes."""
    a, b = _zone_keywords(first.zone), _zone_keywords(second.zone)
    return bool(a & b & WHOLE_VIDEO_PARTS) and _same_zone(first.zone, second.zone)


def _is_tyre_only(zone: str) -> bool:
    """'Neumático delantero derecho': the tyre itself is level 4, not body damage."""
    words = set(re.findall(r"[a-z]+", _plain(zone)))
    return bool(words & {"neumatico", "neumaticos", "cubierta"}) and not words & {"llanta", "llantas", "tapacubos"}


def _damage_type(description: str) -> str | None:
    text = _plain(description)
    for kind, stems in _DAMAGE_TYPES.items():
        if any(stem in text for stem in stems):
            return kind
    return None


def _same_type(first: Damage, second: Damage) -> bool:
    a, b = _damage_type(first.description), _damage_type(second.description)
    return a is None or b is None or a == b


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
    """Merge finds of the same damage: same part, same type of damage, at most MERGE_GAP_S apart.

    Each damage is compared with the FIRST find of a group, not with the last one added, so a
    walk along the car can't chain neighbouring damages (bumper -> light -> tailgate) into one."""
    order = sorted(range(len(damages)), key=lambda i: (damages[i].t_start, damages[i].t_end))
    seeds: list[int] = []          # first find of each group
    owner: dict[int, int] = {}     # damage index -> seed index
    for i in order:
        d = damages[i]
        match = next((s for s in seeds
                      if _same_zone(damages[s].zone, d.zone) and _same_type(damages[s], d)
                      and (_time_gap(damages[s], d) <= MERGE_GAP_S or _seen_all_video(damages[s], d))), None)
        if match is None:
            seeds.append(i)
            owner[i] = i
        else:
            owner[i] = match

    def find(index: int) -> int:
        return owner[index]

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
    if damage.frame_path is not None:
        if not damage.frame_path or not Path(damage.frame_path).is_file():
            damage.frame_path = None
            return damage, None
        frame_path = Path(damage.frame_path)
    elif vlm.ask_images is _DEFAULT_ASK_IMAGES:
        return damage, None
    else:
        frame_path = Path(out_dir) / f"damage_{damage.id}.jpg"
    prompt = CONFIRMATION_PROMPT.format(
        damage_id=damage.id,
        zone=damage.zone,
        description=damage.description,
        t_start=damage.t_start,
        t_end=damage.t_end,
    )
    try:
        response = vlm.ask_images(prompt, [str(frame_path)], schema=DamageConfirmation, **_model_kw())
        confirmation = DamageConfirmation.model_validate(response)
    except Exception as error:
        damage.status = "pendiente"
        damage.bbox = None
        return damage, f"No se pudo confirmar el desperfecto {damage.id}: {error}"

    damage.bbox = _normalized_bbox(confirmation.bbox)
    if confirmation.answer in {"reflection", "dirt"} or (DROP_REJECTED and confirmation.answer == "no"):
        return None, None
    damage.status = "confirmado" if confirmation.answer == "yes" else "pendiente"
    damage.frame_path = str(frame_path)
    return damage, None


def _model_kw(frames: bool = False) -> dict:
    kw = {"model": VIDEO_MODEL} if VIDEO_MODEL else {}
    if frames and FRAME_MAX_SIDE != vlm.MAX_SIDE:
        kw["max_side"] = FRAME_MAX_SIDE  # send window frames at the size they were cut
    return kw


def _prepare_video_for_vlm(video_path: str, out_dir: str | Path) -> tuple[str, str | None]:
    src = Path(video_path)
    if not src.is_file():
        return video_path, None
    ext = src.suffix.lower()
    size = src.stat().st_size
    if size <= 13_500_000 and ext not in {".mov", ".webm"}:
        return video_path, None
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    dest = out / f"{src.stem}_720p.mp4"
    try:
        import subprocess
        import imageio_ffmpeg

        ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
        scale = "scale='if(gt(iw,ih),1280,-2)':'if(gt(iw,ih),-2,1280)'"
        subprocess.run(
            [
                ffmpeg, "-y", "-loglevel", "error", "-i", str(src), "-vf", scale, "-r", "15",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "26",
                "-movflags", "+faststart", "-an", str(dest),
            ],
            check=True, timeout=240,
        )
        if dest.is_file() and dest.stat().st_size > 13_500_000:
            scale_small = "scale='if(gt(iw,ih),960,-2)':'if(gt(iw,ih),-2,960)'"
            dest_small = out / f"{src.stem}_540p.mp4"
            subprocess.run(
                [
                    ffmpeg, "-y", "-loglevel", "error", "-i", str(src), "-vf", scale_small, "-r", "12",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "31",
                    "-movflags", "+faststart", "-an", str(dest_small),
                ],
                check=True, timeout=240,
            )
            if dest_small.is_file() and dest_small.stat().st_size > 0:
                dest = dest_small
        if dest.is_file() and dest.stat().st_size > 0:
            return str(dest), f"Vídeo preparado ({size / 1e6:.1f} MB -> {dest.stat().st_size / 1e6:.1f} MB)"
    except Exception as error:
        return video_path, f"No se pudo reducir el vídeo ({error}); se analiza el original"
    return video_path, None


def inspect_video(video_path: str, out_dir: str | Path, frames_video: str | None = None) -> VehicleCheckin:
    """Inspect, merge and visually confirm candidate exterior damages.

    video_path: the video for the whole-video call (can be the light 1280 px copy).
    frames_video: where frames are cut from for the window pass and the sheet photos. Pass the
    ORIGINAL phone video here so small scratches keep their detail. Defaults to video_path."""
    explicit_frames = frames_video is not None
    orig_ext = Path(video_path).suffix.lower()
    vlm_video, prep_note = _prepare_video_for_vlm(video_path, out_dir)
    if not explicit_frames:
        frames_video = vlm_video if orig_ext in {".mov", ".webm"} else video_path
    whole_ok = False
    try:
        checkin = VehicleCheckin.model_validate(vlm.ask_video(PROMPT, vlm_video, schema=VehicleCheckin, **_model_kw()))
        whole_ok = True
    except Exception as error:  # the frame-window pass below can still find the damage
        checkin = VehicleCheckin(notes=[f"Análisis del vídeo completo no disponible: {error}"])
    if prep_note:
        checkin.notes.insert(0, prep_note)
    damages = list(checkin.damages)

    try:
        windows = frames.extract_video_windows(frames_video, sample_fps=SAMPLE_FPS, window_size=WINDOW_SIZE,
                                               overlap=WINDOW_OVERLAP, max_side=FRAME_MAX_SIDE)
    except Exception as error:
        checkin.notes.append(f"No se pudieron analizar fotogramas: {error}")
        windows = []

    def inspect_window(window):
        timestamps, images = window
        timestamp_text = ", ".join(f"{timestamp:.3f}" for timestamp in timestamps)
        prompt = FRAME_WINDOW_PROMPT.format(timestamps=timestamp_text)
        try:
            response = vlm.ask_images(prompt, images, schema=DamageBatch, **_model_kw(frames=True))
            return _window_damages(response, timestamps), None
        except Exception as error:
            return None, f"Error analizando fotogramas {timestamps[0]:.1f}-{timestamps[-1]:.1f}s: {error}"

    with ThreadPoolExecutor(max_workers=4) as executor:
        window_results = list(executor.map(inspect_window, windows))
    windows_ok = 0
    for window_damages, note in window_results:
        if window_damages is not None:
            windows_ok += 1
            damages.extend(window_damages)
        if note:
            checkin.notes.append(note)

    if not whole_ok and windows_ok == 0:
        # Nothing was analysed: an empty sheet would look like a car with no damage.
        raise RuntimeError("Vídeo no analizado: " + ("; ".join(checkin.notes) or "sin respuesta del modelo"))
    if windows and windows_ok < len(windows):
        checkin.notes.append(f"Solo se analizaron {windows_ok} de {len(windows)} tramos del vídeo")
    damages = [d for d in damages if not _is_tyre_only(d.zone)]
    checkin.damages = merge_duplicate_damages(damages)
    try:
        frames.save_damage_frames(frames_video, checkin.damages, out_dir)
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
