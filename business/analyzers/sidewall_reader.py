"""Nivel 2: foto del flanco → datos del neumático.

rodi.level2 manda la foto (original + con contraste) a un modelo de visión, que transcribe
las marcas; después el parser del nivel 1 las decodifica.
"""
from pathlib import Path

from rodi.level2 import read_sidewall

from business.analyzers.sidewall_parser import to_sidewall
from business.domain.models import Sidewall


def read(image_path: Path, image_url: str | None = None) -> Sidewall:
    return to_sidewall(read_sidewall(str(image_path)), image=image_url or Path(image_path).name)
