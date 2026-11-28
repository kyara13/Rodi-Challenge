"""Nivel 2: foto del flanco → texto → Sidewall.  TODO (equipo de análisis)."""
from pathlib import Path

from business.analyzers.sidewall_parser import parse
from business.domain.models import Sidewall


def read(image_path: Path) -> Sidewall:
    # TODO: OCR / modelo de visión (business/ai/vision.py) para obtener el texto
    text = ""
    result = parse(text)
    result.image = image_path.name
    return result
