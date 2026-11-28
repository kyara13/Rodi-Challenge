"""Nivel 3: 1-3 fotos de la banda → profundidad interior/centro/exterior.  TODO (equipo de análisis)."""
from pathlib import Path

from business.domain.models import Tread, TreadDepth


def measure(image_paths: list[Path]) -> Tread:
    # TODO: visión por ordenador. Error objetivo ≤ 0,5 mm.
    depth = TreadDepth()
    values = [v for v in (depth.inner, depth.center, depth.outer) if v is not None]
    return Tread(
        images=[p.name for p in image_paths],
        depth_mm=depth,
        min_depth_mm=min(values) if values else None,
        confidence=0.0,
    )
