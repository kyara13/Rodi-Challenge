"""Endpoints de análisis: reciben imágenes/vídeo y devuelven el JSON del contrato."""
import shutil
import tempfile
from pathlib import Path

from fastapi import APIRouter, UploadFile

from business.analyzers import damage_detector, sidewall_parser, sidewall_reader, tread_measurer
from business.domain.models import Damage, Sidewall, Tread

router = APIRouter(prefix="/analyze", tags=["analyze"])


def _save_uploads(files: list[UploadFile]) -> list[Path]:
    tmp = Path(tempfile.mkdtemp())
    paths = []
    for f in files:
        p = tmp / (f.filename or "upload")
        with p.open("wb") as out:
            shutil.copyfileobj(f.file, out)
        paths.append(p)
    return paths


@router.post("/sidewall-text", response_model=Sidewall)
def sidewall_text(text: str):
    """Nivel 1: texto transcrito → datos del neumático."""
    return sidewall_parser.parse(text)


@router.post("/sidewall", response_model=Sidewall)
def sidewall(files: list[UploadFile]):
    """Nivel 2: foto del flanco."""
    return sidewall_reader.read(_save_uploads(files)[0])


@router.post("/tread", response_model=Tread)
def tread(files: list[UploadFile]):
    """Nivel 3: 1-3 fotos de la banda."""
    return tread_measurer.measure(_save_uploads(files))


@router.post("/video360", response_model=list[Damage])
def video360(files: list[UploadFile]):
    """Nivel 5: vídeo 360°."""
    return damage_detector.detect(_save_uploads(files)[0])
