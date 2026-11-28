"""Dónde se guardan las fotos subidas y las imágenes que genera el análisis.

Todo va a MEDIA_DIR (por defecto out/media, fuera de git) y la API lo sirve en /media,
así el móvil puede enseñar "lo que ha detectado la cámara" con una simple URL.
"""
import os
import shutil
import uuid
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()

MEDIA_DIR = Path(os.getenv("MEDIA_DIR", "out/media")).resolve()
MEDIA_URL = "/media"


def new_folder(prefix: str) -> Path:
    folder = MEDIA_DIR / f"{prefix}_{uuid.uuid4().hex[:12]}"
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def save_file(src, folder: Path, name: str) -> Path:
    """Copia un fichero subido (objeto con .read o ruta) dentro de folder."""
    dest = folder / name
    if hasattr(src, "read"):
        with dest.open("wb") as out:
            shutil.copyfileobj(src, out)
    else:
        shutil.copyfile(src, dest)
    return dest


def url(path: str | Path | None) -> str | None:
    """Ruta en disco → URL pública (/media/...). None si no existe o está fuera de MEDIA_DIR."""
    if not path:
        return None
    p = Path(path).resolve()
    if not p.exists():
        return None
    try:
        return f"{MEDIA_URL}/{p.relative_to(MEDIA_DIR).as_posix()}"
    except ValueError:
        return None
