"""Nivel 5: vídeo 360° → lista de daños localizados.  TODO (equipo de análisis)."""
from pathlib import Path

from business.domain.models import Damage


def detect(video_path: Path) -> list[Damage]:
    # TODO: extraer frames (OpenCV), detectar daños, asignar zona de la lista fija (docs/contrato-json.md)
    return []
