"""Nivel 3: fotos de la banda → profundidad interior / centro / exterior.

Motor: rodi.level3. Una moneda de 1 € de pie en la ranura hace de regla:
1. lector del anillo dorado (RANSAC, el más preciso) · 2. Hough/gradiente para cualquier moneda
3. el modelo de visión solo rellena una zona que ninguno de los dos pudo leer.
Cada foto genera además una imagen de control (moneda en rojo, banda en azul/verde) para que
el mecánico vea qué ha medido la cámara y pueda repetir la foto si no cuadra.
"""
from pathlib import Path

from rodi import level3, quality

from business.domain.models import GrooveReading, Tread, TreadDepth
from business.media import url

ZONE_FROM_RODI = {"inner_mm": "inner", "center_mm": "center", "outer_mm": "outer"}


def check_quality(path: Path) -> list[str]:
    try:
        return quality.check_image(str(path))
    except Exception as e:
        return [f"No se pudo revisar la foto: {e}"]


def measure_groove(
    path: Path, zone: str, use_vlm: bool = True, burst_paths: list[Path] | None = None
) -> GrooveReading:
    """Una foto o ráfaga corta (~1 s) = una ranura. Combina votos estáticos y de vídeo."""
    path = Path(path)
    all_paths = [str(path)] + [str(Path(p)) for p in (burst_paths or [])]
    debug_path = path.with_name(f"{path.stem}_check.jpg")
    depth, method, ens_warnings = level3.measure_groove_sequence(
        all_paths, str(debug_path), use_vlm=use_vlm, guided=True  # app photo: coin inside the guide circle
    )
    q_warn = check_quality(path)
    for w in ens_warnings:
        if w not in q_warn:
            q_warn.append(w)
    return GrooveReading(
        zone=zone,
        depth_mm=depth,
        method=method,
        image=url(path),
        debug_image=url(debug_path) if debug_path.exists() else None,
        quality_warnings=q_warn,
    )


def measure(image_paths: list[Path], use_vlm: bool = True) -> Tread:
    """1-3 fotos de golpe (script de corrección o subida múltiple). Ver docs/PROTOCOL.md."""
    paths = [Path(p) for p in image_paths][:3]
    debug_dir = paths[0].parent if paths else None
    t = level3.measure_tread([str(p) for p in paths], use_vlm=use_vlm,
                             debug_dir=str(debug_dir) if debug_dir else None)
    depth = TreadDepth(inner=t.inner_mm, center=t.center_mm, outer=t.outer_mm)
    debug = [url(p.with_name(f"{p.stem}_l3.jpg")) for p in paths]
    return Tread(
        images=[url(p) or p.name for p in paths],
        depth_mm=depth,
        min_depth_mm=t.min_mm(),
        confidence=t.confidence,
        method=t.method,
        debug_images=[d for d in debug if d],
        notes=list(t.notes),
    )
