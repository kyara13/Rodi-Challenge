"""Level 2: read the sidewall from a real photo.

Uses automatic full-tyre circle detection + polar unwrapping (laying curved 360° sidewall text
out into straight horizontal CLAHE-enhanced strips, both upright and 180°-inverted) alongside
the enhanced full photo. All ETRTO decoding happens in rodi.level1.
"""
import cv2
import numpy as np
from PIL import Image, ImageFilter, ImageOps
from pydantic import BaseModel

from rodi import vlm
from rodi.level1 import decode_tyre_text
from rodi.level3_ring import fit_circle_ransac
from rodi.schemas import TyreSpec

PROMPT = """You are reading the sidewall of a car tyre in a workshop photo.
Attached are contrast-enhanced and original views of the photo. When the full circular tyre is visible,
two horizontal unwrapped polar strips of the 360° sidewall (upright and inverted 180°) are also attached
so curved or upside-down markings appear straight left-to-right.
The text is moulded black-on-black rubber, may be curved, upside down, dirty or partly hidden.
Transcribe ONLY what is printed, character by character. Do not guess or complete missing characters:
use null for anything you cannot read.

Return:
- size_text: the size marking, e.g. "205/55 R16" (also "225/40ZR18", "P215/65R16", "235/65R16C")
- load_speed_text: the load index + speed symbol, e.g. "91V", "92(Y)", "115/113R"
- dot_text: the full DOT code exactly as printed, e.g. "DOT EX 4F 2R 3423" or "DOT 1UA BEFD11".
  The last 4 digits (week+year) are often inside an oval/box on the outer sidewall; include everything after DOT.
- brand, model: tyre brand and model name (e.g. brand "NEXEN", model "N'blue S")
- other_text: other markings (XL, M+S, 3PMSF, RunFlat, Extra Load, OUTSIDE, INSIDE, TUBELESS, RADIAL...), space separated
"""

# Small moulded lettering: send the photo bigger than the default, to the strong model
SIDEWALL_MAX_SIDE = 2048


class SidewallText(BaseModel):
    size_text: str | None = None
    load_speed_text: str | None = None
    dot_text: str | None = None
    brand: str | None = None
    model: str | None = None
    other_text: str | None = None


def enhance(img: Image.Image) -> Image.Image:
    """CLAHE on the L channel: makes black-on-black lettering stand out."""
    lab = cv2.cvtColor(np.array(img), cv2.COLOR_RGB2LAB)
    l, a, b = cv2.split(lab)
    l = cv2.createCLAHE(clipLimit=3.5, tileGridSize=(8, 8)).apply(l)
    return Image.fromarray(cv2.cvtColor(cv2.merge((l, a, b)), cv2.COLOR_LAB2RGB))


def detect_tyre_circle(bgr: np.ndarray) -> tuple[float, float, float] | None:
    """Detect outer tyre circle (cx, cy, r_outer) when a whole wheel/tyre is photographed."""
    h, w = bgr.shape[:2]
    if min(h, w) < 180:
        return None
    scale = 512.0 / max(h, w)
    small = cv2.resize(bgr, (max(1, int(round(w * scale))), max(1, int(round(h * scale)))), interpolation=cv2.INTER_AREA)
    sh, sw = small.shape[:2]
    hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
    rubber = ((hsv[:, :, 2] < 110) & (hsv[:, :, 1] < 105)).astype(np.uint8) * 255
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    rubber = cv2.morphologyEx(rubber, cv2.MORPH_OPEN, k)
    cnts, _ = cv2.findContours(rubber, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not cnts:
        return None
    cnt = max(cnts, key=cv2.contourArea)
    if cv2.contourArea(cnt) < 0.14 * sh * sw:
        return None
    fit = fit_circle_ransac(cnt.reshape(-1, 2), seed=0)
    if not fit:
        return None
    cx, cy, r, inlier_ratio = fit
    if not (0.26 * min(sh, sw) <= r <= 0.54 * min(sh, sw)) or inlier_ratio < 0.15:
        return None
    yy, xx = np.mgrid[0:sh, 0:sw]
    d = np.hypot(xx - cx, yy - cy)
    ann = (d >= 0.65 * r) & (d <= 0.94 * r)
    out = (d >= 1.06 * r) & (d <= 1.25 * r)
    if ann.sum() < 250 or out.sum() < 80:
        return None
    ann_rub = float((rubber[ann] > 0).mean())
    out_rub = float((rubber[out] > 0).mean())
    if ann_rub >= 0.75 and out_rub <= 0.42:
        return float(cx / scale), float(cy / scale), float(r / scale)
    return None


def unwrap_sidewall_strips(img: Image.Image) -> list[Image.Image]:
    """Unwrap full-circle tyre sidewall into horizontal upright + 180°-inverted CLAHE panoramas."""
    rgb = np.array(img)
    bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    circle = detect_tyre_circle(bgr)
    if circle is None:
        return []
    cx, cy, r_max = circle
    # Unwrap 405° (360° + 45° seam overlap) in two stacked rows per image so aspect ratio stays VLM-friendly
    angles = np.linspace(0.0, 2.0 * np.pi * 1.125, 2400, dtype=np.float32)
    radii = np.linspace(0.50 * r_max, 0.97 * r_max, 320, dtype=np.float32)
    map_x = (cx + np.outer(radii, np.cos(angles))).astype(np.float32)
    map_y = (cy + np.outer(radii, np.sin(angles))).astype(np.float32)
    band_bgr = cv2.remap(bgr, map_x, map_y, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)[::-1, :]

    lab = cv2.cvtColor(band_bgr, cv2.COLOR_BGR2LAB)
    l, a, b = cv2.split(lab)
    l = cv2.createCLAHE(clipLimit=4.2, tileGridSize=(8, 8)).apply(l)
    enh_rgb = cv2.cvtColor(cv2.merge((l, a, b)), cv2.COLOR_LAB2RGB)

    # Stack left half + right half (with 120 px overlap) into a compact 656x1320 sheet so VLM resizing preserves full text height
    half = 1260
    sep = np.full((16, half, 3), 255, dtype=np.uint8)
    sheet_up = np.vstack([enh_rgb[:, :half], sep, enh_rgb[:, 2400 - half :]])
    inv_rgb = cv2.rotate(enh_rgb, cv2.ROTATE_180)
    sheet_inv = np.vstack([inv_rgb[:, :half], sep, inv_rgb[:, 2400 - half :]])
    return [Image.fromarray(sheet_up), Image.fromarray(sheet_inv)]


def find_tyre_circle_centered(img: Image.Image) -> tuple[float, float, float]:
    """Respaldo cuando detect_tyre_circle no encuentra la rueda entera: la guía de la cámara de la app la deja
    centrada, así que se busca un círculo grande cerca del centro; si no hay, se usa el centro de la foto."""
    w, h = img.size
    s = 800 / max(w, h)
    small = cv2.resize(np.array(img.convert("L")), None, fx=s, fy=s)
    sh, sw = small.shape[:2]
    circles = cv2.HoughCircles(cv2.medianBlur(small, 7), cv2.HOUGH_GRADIENT, dp=1.2, minDist=5, param1=60, param2=25,
                               minRadius=int(0.30 * min(sh, sw)), maxRadius=int(0.52 * min(sh, sw)))
    best = None
    if circles is not None:
        for x, y, r in circles[0]:
            d = float(np.hypot(x - sw / 2, y - sh / 2))
            if d < 0.18 * min(sh, sw):
                score = r - 1.5 * d
                if best is None or score > best[0]:
                    best = (score, x, y, r)
    if best is None:
        return w / 2, h / 2, 0.45 * min(w, h)
    _, x, y, r = best
    return x / s, y / s, r / s


def unwrap_sidewall_centered(img: Image.Image, inner: float = 0.70, outer: float = 1.32, out_width: int = 2048) -> list[Image.Image]:
    """Desenrolla el flanco suponiendo la rueda centrada (banda ancha 0,70-1,32 R porque el círculo puede no ser exacto).
    Devuelve las dos mitades con CLAHE y las dos giradas 180°."""
    cx, cy, r = find_tyre_circle_centered(img)
    rgb = np.array(img.convert("RGB"))
    polar = cv2.warpPolar(rgb, (int(r * outer), 4096), (cx, cy), r * outer, cv2.WARP_POLAR_LINEAR)
    band = cv2.rotate(polar[:, int(r * inner):int(r * outer)], cv2.ROTATE_90_COUNTERCLOCKWISE)
    gray = cv2.createCLAHE(clipLimit=4.0, tileGridSize=(16, 4)).apply(cv2.cvtColor(band, cv2.COLOR_RGB2GRAY))
    half = gray.shape[1] // 2
    strips = []
    for part in (gray[:, :half], gray[:, half:]):
        hh = max(1, int(out_width * part.shape[0] / part.shape[1]))
        strips.append(Image.fromarray(cv2.resize(part, (out_width, hh))).convert("RGB"))
    return strips + [st.rotate(180) for st in strips]


def join_fields(t: dict) -> str:
    parts = [t.get(k) for k in ("brand", "model", "size_text", "load_speed_text", "other_text")]
    dot = t.get("dot_text")
    if dot:
        parts.append(dot if dot.upper().lstrip().startswith("DOT") else "DOT " + dot)
    return " ".join(p for p in parts if p)


def spec_from_transcription(t: dict) -> TyreSpec:
    spec = decode_tyre_text(join_fields(t))
    brand = (t.get("brand") or "").strip()
    # A brand never has digit groups; if the model put the size there ("T125/90D17"), it is not a brand
    if brand and not spec.brand and sum(c.isdigit() for c in brand) < 3:
        spec.brand = brand.title()
    if t.get("model"):
        spec.model = t["model"].strip()
    return spec


def _vote(specs: list[TyreSpec]) -> TyreSpec:
    """Majority vote per field across several reads; ties go to the most complete read."""
    from collections import Counter

    specs = sorted(specs, key=lambda sp: sp.confidence, reverse=True)
    best = specs[0].model_copy(deep=True)
    groups = [
        ("width_mm",),
        ("aspect_ratio",),
        ("rim_in", "construction"),
        ("load_index", "load_index_dual", "load_kg"),
        ("speed_symbol", "max_speed_kmh"),
        ("dot_week", "dot_year", "age_years"),
        ("dot_code",),
        ("brand",),
        ("model",),
        ("mounting_side",),
    ]
    for fields in groups:
        values = [tuple(getattr(sp, f) for f in fields) for sp in specs if getattr(sp, fields[0]) is not None]
        if not values:
            continue
        winner, count = Counter(values).most_common(1)[0]
        if count > 1 or getattr(best, fields[0]) is None:
            for f, v in zip(fields, winner):
                setattr(best, f, v)
    dot_present = best.dot_year if best.dot_year is not None else (best.dot_code if best.mounting_side == "INSIDE" else None)
    core = [best.width_mm, best.aspect_ratio, best.rim_in, best.load_index, best.speed_symbol, dot_present]
    best.confidence = round(sum(v is not None for v in core) / len(core), 2)
    return best


def read_sidewall(image_path: str, reads: int = 1) -> TyreSpec:
    """Read the sidewall: enhanced + original photo (+ polar unwrapped strips when full tyre is visible).
    reads > 1 adds a sharpened grey view and votes per field."""
    img = vlm.load_image(image_path, SIDEWALL_MAX_SIDE)
    polar_strips = unwrap_sidewall_strips(img)

    gray_sharp = (
        ImageOps.autocontrast(img.convert("L"))
        .filter(ImageFilter.UnsharpMask(radius=2, percent=180))
        .convert("RGB")
    )
    primary_view = [enhance(img), img, *polar_strips]
    views = [primary_view, [gray_sharp, img, *polar_strips], [img]][: max(1, reads)]
    specs, errors = [], []
    for view in views:
        try:
            specs.append(
                spec_from_transcription(
                    vlm.ask_images(PROMPT, view, schema=SidewallText, strong=True, max_side=SIDEWALL_MAX_SIDE)
                )
            )
        except Exception as e:
            errors.append(str(e))
    if specs and all(sp.width_mm is None for sp in specs):  # maybe a partial close-up photo is upside down
        flipped = img.rotate(180)
        try:
            rotated = spec_from_transcription(
                vlm.ask_images(
                    PROMPT,
                    [enhance(flipped), flipped],
                    schema=SidewallText,
                    strong=True,
                    max_side=SIDEWALL_MAX_SIDE,
                )
            )
            if rotated.width_mm is not None:
                rotated.notes.append("leído con la foto girada 180°")
            specs.append(rotated)
        except Exception as e:
            errors.append(str(e))
    # Último recurso (29 nov): si no se detectó la rueda entera (sin tiras polares) y sigue faltando la medida
    # o la carga/velocidad, se desenrolla suponiendo la rueda centrada por la guía de la cámara. Una llamada más.
    if not polar_strips and (not specs or all(sp.width_mm is None or sp.load_index is None for sp in specs)):
        try:
            unwrapped = spec_from_transcription(vlm.ask_images(PROMPT, unwrap_sidewall_centered(img), schema=SidewallText,
                                                               strong=True, max_side=SIDEWALL_MAX_SIDE))
            if unwrapped.width_mm is not None:
                unwrapped.notes.append("leído con el flanco desenrollado")
            specs.append(unwrapped)
        except Exception as e:
            errors.append(str(e))
    if not specs:
        return TyreSpec(notes=[f"error leyendo el flanco: {errors[-1] if errors else 'sin respuesta'}"])
    spec = _vote(specs)
    if len(specs) > 1 and len({sp.width_mm for sp in specs if sp.width_mm is not None}) > 1:
        spec.notes.append("lecturas distintas entre intentos: revisar la medida")
    return spec
