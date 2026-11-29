"""Level 2: read the sidewall from a real photo.

The vision model only transcribes what is printed; all decoding happens in level1,
so the rules live in one place.
"""
import cv2
import numpy as np
from PIL import Image
from pydantic import BaseModel

from rodi import vlm
from rodi.level1 import decode_tyre_text
from rodi.schemas import TyreSpec

PROMPT = """You are reading the sidewall of a car tyre in a workshop photo.
Two versions of the same photo are attached: CLAHE contrast-enhanced first, then the original colours.
Cross-check both: the enhanced image reveals faint embossed lettering, while the original avoids enhancement artefacts.
Scan the ENTIRE 360° rubber tyre ring carefully — top arc, left and right flanks, and the upside-down bottom arc —
looking closely near the rim bead and mid-sidewall for small moulded black-on-black characters.
Transcribe every legible character of visible size, load/speed, DOT, and brand/model markings even when faint, curved,
or upside down. Never return null for an entire field just because minor surrounding characters are worn or dirty:
write down all characters you can read (only use null when a marking is completely absent or illegible).
Do not invent specs that are not visible on the tyre.

Return:
- size_text: the size marking, e.g. "205/55 R16" (also "225/40ZR18", "P215/65R16", "235/65R16C", "T125/80R17")
- load_speed_text: the load index + speed symbol, e.g. "91V", "92(Y)", "115/113R"
- dot_text: the DOT code as printed, e.g. "DOT EX 4F 2R 3423". Always include the 4-digit week+year stamp (often inside a sunken oval/box near the rim) whenever legible, even if middle plant characters are worn.
- brand, model: tyre brand and model name
- other_text: other markings (XL, M+S, 3PMSF, RunFlat, Extra Load, SSR, RFT...), space separated
- raw_all_text: all legible text and numbers read around the entire 360° sidewall ring, space separated
"""


class SidewallText(BaseModel):
    size_text: str | None = None
    load_speed_text: str | None = None
    dot_text: str | None = None
    brand: str | None = None
    model: str | None = None
    other_text: str | None = None
    raw_all_text: str | None = None


def enhance(img: Image.Image) -> Image.Image:
    """CLAHE on the L channel: makes black-on-black lettering stand out."""
    lab = cv2.cvtColor(np.array(img), cv2.COLOR_RGB2LAB)
    l, a, b = cv2.split(lab)
    l = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8, 8)).apply(l)
    return Image.fromarray(cv2.cvtColor(cv2.merge((l, a, b)), cv2.COLOR_LAB2RGB))


def join_fields(t: dict) -> str:
    parts = [t.get(k) for k in ("brand", "model", "size_text", "raw_all_text", "load_speed_text", "other_text")]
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
    groups = [("width_mm",), ("aspect_ratio",), ("rim_in", "construction"),
              ("load_index", "load_index_dual", "load_kg", "load_kg_dual"), ("speed_symbol", "max_speed_kmh"),
              ("dot_week", "dot_year", "age_years", "age_status"), ("brand",), ("model",)]
    for fields in groups:
        values = [tuple(getattr(sp, f) for f in fields) for sp in specs if getattr(sp, fields[0]) is not None]
        if not values:
            continue
        winner, count = Counter(values).most_common(1)[0]
        if count > 1 or getattr(best, fields[0]) is None:
            for f, v in zip(fields, winner):
                setattr(best, f, v)
    core = [best.width_mm, best.aspect_ratio, best.rim_in, best.load_index, best.speed_symbol, best.dot_year]
    best.confidence = round(sum(v is not None for v in core) / len(core), 2)
    return best


def read_sidewall(image_path: str, reads: int = 1) -> TyreSpec:
    """Read the sidewall: one call with the enhanced + original photo (two views, one request).
    reads > 1 adds a sharpened grey view and votes per field."""
    img = vlm.load_image(image_path, max_side=2048)
    from PIL import ImageFilter, ImageOps

    gray_sharp = ImageOps.autocontrast(img.convert("L")).filter(ImageFilter.UnsharpMask(radius=2, percent=180)).convert("RGB")
    views = [[enhance(img), img], [gray_sharp, img], [img]][:max(1, reads)]
    specs, errors = [], []
    for view in views:
        try:
            specs.append(spec_from_transcription(vlm.ask_images(PROMPT, view, schema=SidewallText, max_side=2048)))
        except Exception as e:
            errors.append(str(e))
    if specs and all(sp.width_mm is None for sp in specs):  # maybe the photo is upside down
        flipped = img.rotate(180)
        try:
            rotated = spec_from_transcription(
                vlm.ask_images(PROMPT, [enhance(flipped), flipped], schema=SidewallText, max_side=2048)
            )
            if rotated.width_mm is not None:
                rotated.notes.append("leído con la foto girada 180°")
            specs.append(rotated)
        except Exception as e:
            errors.append(str(e))
    if not specs:
        return TyreSpec(notes=[f"error leyendo el flanco: {errors[-1] if errors else 'sin respuesta'}"])
    spec = _vote(specs)
    if len(specs) > 1 and len({sp.width_mm for sp in specs}) > 1:
        spec.notes.append("lecturas distintas entre intentos: revisar la medida")
    return spec
