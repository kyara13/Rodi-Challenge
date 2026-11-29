"""Level 3: tread depth at the inner, centre and outer zones from 1 to 3 photos.

Photo order (PROTOCOL.md):
- 3 photos: inner, centre, outer (one coin each). File names with inner/int, center/centro, outer/ext win over order.
- 1 photo with 3 coins: coins left to right = inner, centre, outer
- 1 photo with 1 coin: same value for all zones (lower confidence)

Per photo, classical CV readers in priority order:
1. level3_ensemble: multi-voter 1 € bimetallic lock + look-in calibration (production workshop reader)
2. level3_ring: RANSAC circle on the gold ring (synthetic / clean 2D fallback)
3. level3_cv: Hough + colour-mask fallback (guarded by 1 € bimetallic colour check when COIN=1eur)
The vision model only fills a zone that no CV reader could measure.
"""
import os
from pathlib import Path

import cv2
from pydantic import BaseModel, Field

from rodi import level3_ensemble, level3_ring, vlm
from rodi.level3_cv import COIN, COIN_D_MM, draw_debug, find_coin_shape, find_coins, read_image
from rodi.schemas import TreadDepth

ZONES = ("inner_mm", "center_mm", "outer_mm")
ZONE_KEYWORDS = {
    "inner_mm": {"inner", "interior", "int", "in", "i"},
    "center_mm": {"center", "centre", "centro", "cen", "mid", "c"},
    "outer_mm": {"outer", "exterior", "ext", "out", "e", "o"},
}
RING_CONFIDENCE_FLOOR = 0.5

VLM_PROMPT = f"""These are workshop photos of ONE car tyre's tread, used to measure groove depth.
A euro coin ({COIN}, diameter {COIN_D_MM} mm) may be standing in the grooves, touching the groove floor,
photographed at tread level: the rubber in front hides the bottom of the coin and the hidden height equals the groove depth.
For a 1 € coin the gold outer ring is about 3.5 mm wide: if it is completely hidden, the depth is at least 3.5 mm.
Tread wear indicator bars sit at 1.6 mm. A new tyre has about 8 mm.
The photos are, in order: {{order}}.
Estimate the groove depth in mm at the inner, centre and outer zones. Use null for a zone you cannot see.
Be precise to 0.5 mm."""


class VLMDepth(BaseModel):
    inner_mm: float | None = None
    center_mm: float | None = None
    outer_mm: float | None = None


class Reading(BaseModel):
    depth_mm: float
    confidence: float
    method: str  # "ring", "ensemble", or "hough"
    warnings: list[str] = Field(default_factory=list)
    voters_mm: dict[str, float] = Field(default_factory=dict)


def zone_from_name(path: str) -> str | None:
    tokens = Path(path).stem.lower().replace("-", "_").replace(" ", "_").split("_")
    if len(tokens) == 1:  # "c.jpg" is just a name; single letters only count in "car1_c.jpg"
        tokens = [t for t in tokens if len(t) > 2]
    hits = [z for z, kws in ZONE_KEYWORDS.items() if set(tokens) & kws]
    return hits[0] if len(hits) == 1 else None


def assign_zones(image_paths: list[str]) -> list[tuple[str, str]]:
    """(zone, path) pairs. Named files go to their zone first, the rest fill the free zones in order."""
    paths = list(image_paths)[:3]
    order = list(ZONES) if len(paths) >= 3 else ["inner_mm", "outer_mm"]
    named = {p: zone_from_name(p) for p in paths}
    taken: dict[str, str] = {}
    for p in paths:
        z = named[p]
        if z and z not in taken:
            taken[z] = p
    rest = [p for p in paths if p not in taken.values()]
    free = [z for z in (order + [z for z in ZONES if z not in order]) if z not in taken]
    for z, p in zip(free, rest):
        taken[z] = p
    return sorted(((z, p) for z, p in taken.items()), key=lambda zp: paths.index(zp[1]))


def _coin_ok(bgr, cx: float, cy: float, r: float, guided: bool = False) -> bool:
    """Reject background circles (banners, chairs, rims) that do not have 1 € bimetallic colours."""
    h, w = bgr.shape[:2]
    if guided and not level3_ensemble.in_guide(float(cx), float(cy), w, h):
        return False
    if COIN != "1eur":
        return True
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB)
    return level3_ensemble.looks_like_one_euro(lab, float(cx), float(cy), float(r) * 0.7125, float(r), relaxed=guided)


def read_groove_sequence(paths: list[str], debug_path: str | None = None, guided: bool = False) -> Reading | None:
    """Multi-voter consensus reading from 1..N burst frames (or a single photo)."""
    if not paths:
        return None
    ens = None
    if COIN == "1eur":
        try:
            ens = level3_ensemble.measure_paths(paths, debug_path=debug_path, guided=guided)
        except Exception:
            ens = None
        if ens is not None and ens.confidence >= RING_CONFIDENCE_FLOOR:
            return Reading(
                depth_mm=float(ens.depth_mm),
                confidence=float(ens.confidence),
                method="ring",
                warnings=list(ens.warnings),
                voters_mm=dict(ens.voters_mm),
            )
    primary = paths[0]
    try:
        ring = level3_ring.measure_photo(primary, debug_path=debug_path)
        if ring is not None and not _coin_ok(level3_ring.load_bgr(primary), ring.cx, ring.cy, ring.r, guided):
            ring = None
    except Exception:
        ring = None
    if ring is not None and ring.confidence >= RING_CONFIDENCE_FLOOR:
        return Reading(depth_mm=float(ring.depth_mm), confidence=float(ring.confidence), method="ring")
    try:
        bgr = read_image(primary)
        coins = find_coin_shape(bgr) or find_coins(bgr)
        coins = [c for c in coins if _coin_ok(bgr, c.cx, c.cy, c.r, guided)]
    except Exception:
        coins = []
    if coins:
        best = max(coins, key=lambda c: c.confidence)
        if debug_path:
            try:
                draw_debug(bgr, [best], debug_path)
            except Exception:
                pass
        return Reading(depth_mm=best.depth_mm, confidence=best.confidence, method="hough")
    if ens is not None:
        return Reading(
            depth_mm=float(ens.depth_mm),
            confidence=float(ens.confidence),
            method="ring",
            warnings=list(ens.warnings),
            voters_mm=dict(ens.voters_mm),
        )
    if ring is not None:
        return Reading(depth_mm=float(ring.depth_mm), confidence=float(ring.confidence), method="ring")
    return None


def read_groove(path: str, debug_path: str | None = None) -> Reading | None:
    """Best single-coin reading for one photo: multi-voter 1 € ensemble first, guarded fallbacks next."""
    return read_groove_sequence([path], debug_path=debug_path)


def _multi_coin(path: str):
    try:
        bgr = read_image(path)
        coins = find_coins(bgr) or find_coin_shape(bgr)
        coins = [c for c in coins if _coin_ok(bgr, c.cx, c.cy, c.r)]
        return coins if len(coins) >= 3 else None
    except Exception:
        return None


def _clip(v):
    return None if v is None else round(min(max(float(v), 0.0), 10.0), 1)


def measure_tread(image_paths: list[str], use_vlm: bool = True, debug_dir: str | None = None) -> TreadDepth:
    image_paths = [str(p) for p in image_paths][:3]
    if not image_paths:
        return TreadDepth(notes=["sin fotos"])
    zones: dict[str, float | None] = {z: None for z in ZONES}
    confs: list[float] = []
    methods: set[str] = set()
    notes: list[str] = []

    def debug_for(p: str) -> str | None:
        if debug_dir is None and os.getenv("DEBUG") != "1":
            return None
        return str(Path(debug_dir or "data/debug") / f"{Path(p).stem}_l3.jpg")

    if len(image_paths) == 1:
        p = image_paths[0]
        coins = _multi_coin(p)
        if coins:
            for z, c in zip(ZONES, coins[:3]):
                zones[z] = c.depth_mm
                confs.append(c.confidence)
            methods.add("cv")
            notes.append("3 monedas en una foto: izquierda a derecha = interior, centro, exterior")
        else:
            r = read_groove(p, debug_for(p))
            if r:
                for z in ZONES:
                    zones[z] = r.depth_mm
                confs.append(r.confidence * 0.6)
                methods.add("cv")
                notes.append("una sola moneda: mismo valor en las 3 zonas")
                notes.extend(r.warnings)
            else:
                notes.append(f"{Path(p).name}: moneda no encontrada")
    else:
        for z, p in assign_zones(image_paths):
            r = read_groove(p, debug_for(p))
            if r:
                zones[z] = r.depth_mm
                confs.append(r.confidence)
                methods.add("cv")
                notes.extend(r.warnings)
            else:
                notes.append(f"{Path(p).name}: moneda no encontrada")

    if use_vlm and any(v is None for v in zones.values()):
        order = (
            ", ".join(f"photo {i}: {z.removesuffix('_mm')}" for i, (z, _) in enumerate(assign_zones(image_paths), 1))
            if len(image_paths) > 1
            else "photo 1: whole tread, inner on the left"
        )
        try:
            est = vlm.ask_images(VLM_PROMPT.format(order=order), image_paths, schema=VLMDepth, strong=True)
            for z in ZONES:
                if zones[z] is None and est.get(z) is not None:
                    zones[z] = float(est[z])
                    confs.append(0.3)
                    methods.add("vlm")
        except Exception as e:
            notes.append(f"VLM no disponible: {e}")

    if zones["center_mm"] is None and zones["inner_mm"] is not None and zones["outer_mm"] is not None:
        zones["center_mm"] = (zones["inner_mm"] + zones["outer_mm"]) / 2
        notes.append("centro interpolado")

    method = "mixed" if len(methods) > 1 else (methods.pop() if methods else "none")
    conf = sum(confs) / 3 if confs else 0.0
    return TreadDepth(
        **{z: _clip(v) for z, v in zones.items()},
        method=method,
        confidence=round(min(conf, 1.0), 2),
        notes=list(dict.fromkeys(notes)),
    )


def measure_groove_sequence(
    paths: list[str], debug_path: str | None = None, use_vlm: bool = True, guided: bool = False
) -> tuple[float | None, str, list[str]]:
    """Measure one groove from 1..N burst frames. Returns (depth_mm, method, warnings)."""
    if not paths:
        return None, "none", []
    r = read_groove_sequence(paths, debug_path, guided=guided)
    if r:
        return _clip(r.depth_mm), "cv", list(r.warnings)
    if not use_vlm:
        return None, "none", []
    try:
        est = vlm.ask_images(
            VLM_PROMPT.format(order="photo 1: one groove (report it as center)"),
            [paths[0]],
            schema=VLMDepth,
            strong=True,
        )
        v = est.get("center_mm")
        return (_clip(v), "vlm", []) if v is not None else (None, "none", [])
    except Exception:
        return None, "none", []


def measure_groove(path: str, debug_path: str | None = None, use_vlm: bool = True) -> tuple[float | None, str]:
    """One groove photo (one zone) for the app's step-by-step flow. Returns (depth_mm, method)."""
    depth, method, _ = measure_groove_sequence([path], debug_path=debug_path, use_vlm=use_vlm)
    return depth, method
