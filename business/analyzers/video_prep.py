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
MAX_MB_UNTOUCHED = 12


def _ffmpeg() -> str | None:
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def _info(path: Path) -> tuple[int, int, float]:
    cap = cv2.VideoCapture(str(path))
    try:
        fps = cap.get(cv2.CAP_PROP_FPS)
        if not fps or fps <= 0 or fps > 240:
            fps = 30.0
        return int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)), fps
    finally:
        cap.release()


def _with_opencv(src: Path, dest: Path, w: int, h: int, fps: float) -> None:
    cap = cv2.VideoCapture(str(src))
    first_frame = None
    try:
        if w <= 0 or h <= 0:
            ok, first_frame = cap.read()
            if not ok or first_frame is None:
                raise RuntimeError("could not read video dimensions")
            h, w = first_frame.shape[:2]
        scale = MAX_SIDE / max(w, h)
        size = (max(2, int(w * scale) // 2 * 2), max(2, int(h * scale) // 2 * 2))
        step = max(1, round(fps / FPS))
        out = cv2.VideoWriter(str(dest), cv2.VideoWriter_fourcc(*"mp4v"), fps / step, size)
        i = 0
        try:
            if first_frame is not None:
                out.write(cv2.resize(first_frame, size, interpolation=cv2.INTER_AREA))
                i = 1
            while True:
                ok, frame = cap.read()
                if not ok:
                    break
                if i % step == 0:
                    out.write(cv2.resize(frame, size, interpolation=cv2.INTER_AREA))
                i += 1
        finally:
            out.release()
    finally:
        cap.release()


def prepare(src: Path) -> tuple[Path, str | None]:
    """Devuelve (vídeo a analizar, nota). Si ya es ligero y compatible, el original."""
    src = Path(src)
    w, h, fps = _info(src)
    size_mb = src.stat().st_size / 1e6
    needs_transcode = w <= 0 or h <= 0 or src.suffix.lower() in {".webm", ".mov"}
    if not needs_transcode and max(w, h) <= MAX_SIDE and size_mb <= MAX_MB_UNTOUCHED:
        return src, None
    dest = src.with_name(f"{src.stem}_720p.mp4")
    if dest == src:
        dest = src.with_name(f"{src.stem}_light.mp4")
    ffmpeg = _ffmpeg()
    try:
        if ffmpeg:
            scale = f"scale='if(gt(iw,ih),{MAX_SIDE},-2)':'if(gt(iw,ih),-2,{MAX_SIDE})'"
            subprocess.run(
                [
                    ffmpeg, "-y", "-loglevel", "error", "-i", str(src), "-vf", scale, "-r", str(FPS),
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "26",
                    "-movflags", "+faststart", "-an", str(dest),
                ],
                check=True, timeout=240,
            )
            if dest.exists() and dest.stat().st_size > 13_500_000:
                scale_small = "scale='if(gt(iw,ih),960,-2)':'if(gt(iw,ih),-2,960)'"
                dest_small = src.with_name(f"{src.stem}_540p.mp4")
                subprocess.run(
                    [
                        ffmpeg, "-y", "-loglevel", "error", "-i", str(src), "-vf", scale_small, "-r", "12",
                        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "31",
                        "-movflags", "+faststart", "-an", str(dest_small),
                    ],
                    check=True, timeout=240,
                )
                if dest_small.exists() and dest_small.stat().st_size > 0:
                    dest = dest_small
        else:
            _with_opencv(src, dest, w, h, fps)
    except Exception as e:
        return src, f"No se pudo reducir el vídeo ({e}); se analiza el original"
    if not dest.exists() or dest.stat().st_size == 0:
        return src, "No se pudo reducir el vídeo; se analiza el original"
    dims = f"{w}x{h} ({size_mb:.0f} MB)" if w > 0 and h > 0 else f"{size_mb:.1f} MB"
    return dest, f"Vídeo reducido de {dims} a {MAX_SIDE} px ({dest.stat().st_size / 1e6:.1f} MB)"
