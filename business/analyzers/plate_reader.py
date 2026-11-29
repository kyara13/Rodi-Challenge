"""Leer la matrícula (y, si se ve, marca/modelo/color) de una foto, con el modelo de visión de rodi/vlm.py."""
import re
from pathlib import Path

from pydantic import BaseModel

from rodi import vlm
from rodi.storage import normalize_plate as _rodi_normalize_plate

PROMPT = """This is a photo of a car taken in a workshop, aimed at its licence plate (Spanish e.g. 1256 MNP, French e.g. AA-123-AA, Portuguese e.g. AA-12-BB or 12-AB-34, or Andorran e.g. C1234).
Read ONLY the registration characters on the plate itself.
IMPORTANT: Ignore the blue EU country strip on the left edge (letters such as E, F, P, or AND / coat of arms) and ignore dealer frame text.
If you can also see the car, give brand, model and colour (in Spanish). Use null for anything you cannot read.
confidence: 0-1, how sure you are of the plate."""

SPANISH_PLATE = re.compile(r"^\d{4}[BCDFGHJKLMNPRSTVWXYZ]{3}$")
SPANISH_PROVINCIAL_PLATE = re.compile(r"^[A-Z]{1,2}\d{4}[A-Z]{1,2}$")
FRENCH_PLATE = re.compile(r"^(?:[A-Z]{2}\d{3}[A-Z]{2}|\d{1,4}[A-Z]{2,3}\d{2})$")
PORTUGUESE_PLATE = re.compile(r"^(?:[A-Z]{2}\d{2}[A-Z]{2}|\d{2}[A-Z]{2}\d{2}|\d{4}[A-Z]{2}|[A-Z]{2}\d{4})$")
ANDORRAN_PLATE = re.compile(r"^(?:[A-Z]\d{4}|MT\d{4}|\d{5})$")

_PLATE_SEPARATORS = re.compile(r"[\s\-·.•⋅]+")
_EU_STRIP_PREFIX = re.compile(r"^(?:AND|E|F|P)[\s\-·.•⋅]+(.+)$")


def is_known_plate_format(plate: str) -> bool:
    return bool(
        SPANISH_PLATE.match(plate)
        or SPANISH_PROVINCIAL_PLATE.match(plate)
        or FRENCH_PLATE.match(plate)
        or PORTUGUESE_PLATE.match(plate)
        or ANDORRAN_PLATE.match(plate)
    )


def _strip_chars(text: str) -> str:
    cleaned = _PLATE_SEPARATORS.sub("", text.strip().upper())
    return _PLATE_SEPARATORS.sub("", _rodi_normalize_plate(cleaned))


def normalize_plate(raw: str) -> str:
    text = raw.strip().upper()
    m = _EU_STRIP_PREFIX.match(text)
    if m:
        candidate = _strip_chars(m.group(1))
        if is_known_plate_format(candidate):
            return candidate
    return _strip_chars(text)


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
        if not is_known_plate_format(r.plate):
            r.confidence = min(r.confidence, 0.5)  # formato raro o mal leída: que la revise
    return r
