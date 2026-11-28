"""Preparar el vídeo del móvil antes de mandarlo al modelo.

Un móvil actual graba en 4K: 40 s son ~200 MB y la llamada con el vídeo entero falla o se corta,
así que el nivel 5 solo veía fotogramas sueltos. Lo reducimos a 1280 px de lado mayor y 15 fps
(unos pocos MB): los daños se siguen viendo y el análisis es mucho más rápido.
"""
import subprocess
from pathlib import Path

import cv2

MAX_SIDE = 1280
FPS = 15
MAX_MB_UNTOUCHED = 25


def _ffmpeg() -> str | None:
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def _info(path: Path) -> tuple[int, int, float]:
    cap = cv2.VideoCapture(str(path))
    try:
        return int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)), cap.get(cv2.CAP_PROP_FPS) or 30.0
    finally:
        cap.release()


def _with_opencv(src: Path, dest: Path, w: int, h: int, fps: float) -> None:
    scale = MAX_SIDE / max(w, h)
    size = (int(w * scale) // 2 * 2, int(h * scale) // 2 * 2)
    step = max(1, round(fps / FPS))
    cap = cv2.VideoCapture(str(src))
    out = cv2.VideoWriter(str(dest), cv2.VideoWriter_fourcc(*"mp4v"), fps / step, size)
    i = 0
    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            if i % step == 0:
                out.write(cv2.resize(frame, size, interpolation=cv2.INTER_AREA))
            i += 1
    finally:
        cap.release()
        out.release()


def prepare(src: Path) -> tuple[Path, str | None]:
    """Devuelve (vídeo a analizar, nota). Si ya es ligero, el original."""
    src = Path(src)
    w, h, fps = _info(src)
    size_mb = src.stat().st_size / 1e6
    if max(w, h) <= MAX_SIDE and size_mb <= MAX_MB_UNTOUCHED:
        return src, None
    dest = src.with_name(f"{src.stem}_720p.mp4")
    ffmpeg = _ffmpeg()
    try:
        if ffmpeg:
            scale = f"scale='if(gt(iw,ih),{MAX_SIDE},-2)':'if(gt(iw,ih),-2,{MAX_SIDE})'"
            subprocess.run([ffmpeg, "-y", "-loglevel", "error", "-i", str(src), "-vf", scale, "-r", str(FPS),
                            "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-an", str(dest)],
                           check=True, timeout=240)
        else:
            _with_opencv(src, dest, w, h, fps)
    except Exception as e:
        return src, f"No se pudo reducir el vídeo ({e}); se analiza el original"
    if not dest.exists() or dest.stat().st_size == 0:
        return src, "No se pudo reducir el vídeo; se analiza el original"
    return dest, f"Vídeo reducido de {w}x{h} ({size_mb:.0f} MB) a {MAX_SIDE} px ({dest.stat().st_size / 1e6:.1f} MB)"
