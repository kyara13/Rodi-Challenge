"""Leer la matrícula (y, si se ve, marca/modelo/color) de una foto, con el modelo de visión de rodi/vlm.py."""
import re
from pathlib import Path

from pydantic import BaseModel

from rodi import vlm
from rodi.storage import normalize_plate

PROMPT = """This is a photo of a car taken in a workshop, aimed at its licence plate (usually Spanish: 4 digits + 3 consonants, e.g. 1256 MNP).
Read the licence plate exactly. If you can also see the car, give brand, model and colour (in Spanish). Use null for anything you cannot read.
confidence: 0-1, how sure you are of the plate."""

SPANISH_PLATE = re.compile(r"^\d{4}[BCDFGHJKLMNPRSTVWXYZ]{3}$")


class PlateRead(BaseModel):
    plate: str | None = None
    brand: str | None = None
    model: str | None = None
    color: str | None = None
    confidence: float = 0.0


def read(image_path: Path) -> PlateRead:
    raw = vlm.ask_images(PROMPT, [str(image_path)], schema=PlateRead)
    r = PlateRead.model_validate(raw)
    if r.plate:
        r.plate = normalize_plate(r.plate)
        if not SPANISH_PLATE.match(r.plate):
            r.confidence = min(r.confidence, 0.5)  # formato raro (extranjera o mal leída): que la revise
    return r
