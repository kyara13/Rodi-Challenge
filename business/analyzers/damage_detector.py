"""Nivel 5: vídeo 360° → daños numerados con zona, gravedad, segundo del vídeo y foto.

Motor: rodi.level5 (el modelo ve el vídeo entero y después ventanas de 6 fotogramas;
se fusionan duplicados y se confirma cada daño sobre su fotograma).
"""
from pathlib import Path

from rodi import level5
from rodi.schemas import Damage as RodiDamage
from rodi.schemas import VehicleCheckin

from business.analyzers import video_prep
from business.domain.models import BBox, Damage
from business.media import url

SEVERITY = {"alta": "high", "media-alta": "high", "media": "medium", "media-baja": "low", "baja": "low"}
TYPE_KEYWORDS = [
    ("rim_scuff", ("llanta", "rueda", "tapacubos")),
    ("crack", ("grieta", "rotura", "roto", "fisura", "agrietad")),
    ("dent", ("abolladura", "bollo", "hundid", "golpe")),
    ("chip", ("desconchad", "picad", "impacto")),
    ("scratch", ("ray", "rozadura", "arañaz", "marca")),
]


def damage_type(description: str) -> str:
    text = (description or "").lower()
    for kind, words in TYPE_KEYWORDS:
        if any(w in text for w in words):
            return kind
    return "other"


def to_damage(d: RodiDamage) -> Damage:
    bbox = BBox(x=d.bbox[0], y=d.bbox[1], w=d.bbox[2], h=d.bbox[3]) if d.bbox and len(d.bbox) == 4 else None
    return Damage(
        number=d.id,
        zone=d.zone,
        damage_type=damage_type(d.description),
        description=d.description,
        severity=SEVERITY.get(d.severity, "medium"),
        video_second=round((d.t_start + d.t_end) / 2, 1),
        frame=url(d.frame_path),
        bbox=bbox,
        confidence=0.9 if d.status == "confirmado" else 0.5,
        status="confirmed" if d.status == "confirmado" else "pending",
    )


def to_rodi(d: Damage) -> RodiDamage:
    """Para comparar entrada y salida con rodi.checkout."""
    t = d.video_second or 0.0
    return RodiDamage(id=d.number, zone=d.zone, description=d.description, severity="media",
                      t_start=t, t_end=t)


def detect(video_path: Path) -> tuple[list[Damage], VehicleCheckin]:
    video_path = Path(video_path)
    out_dir = video_path.parent / "frames"
    out_dir.mkdir(parents=True, exist_ok=True)
    video, note = video_prep.prepare(video_path)
    frames_src = video if video_path.suffix.lower() in {".webm", ".mov"} else video_path
    # Light copy for the whole-video call; transcoded MP4 for WebM/MOV frames, original MP4 otherwise
    checkin = level5.inspect_video(str(video), out_dir, frames_video=str(frames_src))
    if note:
        checkin.notes.insert(0, note)
    return [to_damage(d) for d in checkin.damages], checkin
