"""Endpoints de análisis: reciben fotos/vídeo y devuelven el JSON del contrato (business.domain.models)."""
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from pydantic import BaseModel

from business.analyzers import damage_detector, plate_reader, sidewall_parser, sidewall_reader, tread_measurer
from business.domain.models import Damage, GrooveReading, Sidewall, Tread
from business.media import new_folder, save_file, url

router = APIRouter(prefix="/analyze", tags=["analyze"])


def _save(files: list[UploadFile], prefix: str, names: list[str] | None = None, default_ext: str = ".jpg") -> list[Path]:
    folder = new_folder(prefix)
    paths = []
    for n, f in enumerate(files):
        suffix = Path(f.filename or "").suffix.lower() or default_ext
        name = (names[n] if names and n < len(names) else f"{prefix}_{n + 1}") + suffix
        paths.append(save_file(f.file, folder, name))
    return paths


@router.post("/plate", response_model=plate_reader.PlateRead)
def plate(file: UploadFile = File(...)):
    """Foto de la matrícula → matrícula (+ marca, modelo y color si se ven). Si falla, la app deja escribirla."""
    path = _save([file], "plate")[0]
    try:
        return plate_reader.read(path)
    except Exception as e:
        raise HTTPException(502, f"No se pudo leer la matrícula: {e}")


@router.post("/sidewall-text", response_model=Sidewall)
def sidewall_text(text: str):
    """Nivel 1: texto transcrito → datos del neumático."""
    return sidewall_parser.parse(text)


@router.post("/sidewall", response_model=Sidewall)
def sidewall(file: UploadFile = File(...)):
    """Nivel 2: foto del flanco → datos (modelo de visión + parser del nivel 1)."""
    path = _save([file], "sidewall")[0]
    try:
        return sidewall_reader.read(path, url(path))
    except Exception as e:
        # Mejor algo que nada: se devuelve vacío y el mecánico rellena las casillas a mano
        return Sidewall(image=url(path), notes=[f"No se pudo leer el flanco: {e}"])


@router.post("/groove", response_model=GrooveReading)
def groove(
    zone: Literal["inner", "center", "outer"] = Query(...),
    file: UploadFile = File(...),
    frames: list[UploadFile] = File(default=[]),
    use_vlm: bool = True,
):
    """Nivel 3, paso a paso: UNA foto o ráfaga corta (~1 s) de UNA ranura (moneda de 1 € en el surco).
    Devuelve la profundidad por consenso, la foto de control (moneda + banda marcadas) y avisos de calidad."""
    all_files = [file, *frames]
    names = [zone] + [f"{zone}_f{i + 1}" for i in range(len(frames))]
    saved = _save(all_files, f"groove_{zone}", names)
    return tread_measurer.measure_groove(saved[0], zone, use_vlm=use_vlm, burst_paths=saved[1:])


@router.post("/tread", response_model=Tread)
def tread(files: list[UploadFile] = File(...), use_vlm: bool = True):
    """Nivel 3 de golpe: 1-3 fotos (ver docs/PROTOCOL.md para el orden y los nombres)."""
    names = [Path(f.filename or f"photo_{n}").stem for n, f in enumerate(files)]
    return tread_measurer.measure(_save(files, "tread", names), use_vlm=use_vlm)


class Video360Result(BaseModel):
    plate: str | None = None
    vehicle: str | None = None
    color: str | None = None
    damages: list[Damage] = []
    notes: list[str] = []
    video: str | None = None


@router.post("/video360", response_model=Video360Result)
def video360(file: UploadFile = File(...)):
    """Nivel 5: vídeo 360° → daños numerados con zona, gravedad, segundo y foto. Tarda 1-3 min."""
    path = _save([file], "video360", ["video"], default_ext=".mp4")[0]
    try:
        damages, checkin = damage_detector.detect(path)
    except Exception as e:
        raise HTTPException(502, f"No se pudo analizar el vídeo: {e}")
    return Video360Result(plate=checkin.plate, vehicle=checkin.vehicle, color=checkin.color,
                          damages=damages, notes=checkin.notes, video=url(path))


class PhotoUrl(BaseModel):
    frame: str


@router.post("/photo", response_model=PhotoUrl)
def photo(file: UploadFile = File(...)):
    """Foto suelta (p. ej. de un daño añadido a mano) → la guarda y devuelve su URL /media/..."""
    path = _save([file], "manual")[0]
    return PhotoUrl(frame=url(path) or "")
