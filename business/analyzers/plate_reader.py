"""Level 1: Read the licence plate (and, when visible, vehicle brand/model/colour) from a photo.

Combines:
1. OpenCV plate-region & EU blue-band detector (high-res plate crop for distant/glare shots)
2. Vision-Language Model (rodi/vlm.py) for plate + vehicle brand/model/colour
3. Native macOS Vision OCR fallback/cross-check so plate reading also works 100% offline without API keys
4. European workshop plate validator & formatter (Spanish modern/provincial, French, Andorran, Portuguese)
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageOps
from pydantic import BaseModel, Field

from rodi import vlm
from rodi.storage import normalize_plate

PROMPT = """This is a photo of a vehicle taken in a workshop, aimed at its licence plate
(most commonly Spanish modern format: 4 digits + 3 consonants, e.g. 8958 NBR; could also be Spanish provincial, French AA-123-AA, Andorran, Portuguese, or another European plate).
Read the licence plate characters accurately (ignore the small country letter like 'E' inside the blue EU strip on the left).
If you can also see the car, give brand, model and colour (in Spanish, e.g. Blanco, Negro, Gris, Rojo, Azul).
Use null for anything you cannot read — never guess.
confidence: 0-1, how sure you are of the plate."""

SPANISH_MODERN_RE = re.compile(r"^(\d{4})([BCDFGHJKLMNPRSTVWXYZ]{3})$")
SPANISH_PROV_RE = re.compile(r"^([A-Z]{1,2})(\d{4})([A-Z]{0,2})$")
FRENCH_SIV_RE = re.compile(r"^([A-Z]{2})(\d{3})([A-Z]{2})$")
ANDORRA_RE = re.compile(r"^([A-Z])(\d{4})$")
PORTUGAL_RE = re.compile(r"^([A-Z]{2}\d{2}[A-Z]{2}|\d{2}[A-Z]{2}\d{2}|\d{4}[A-Z]{2}|[A-Z]{2}\d{4})$")


class _VLMPlate(BaseModel):
    plate: str | None = None
    country: str | None = None
    brand: str | None = None
    model: str | None = None
    color: str | None = None
    confidence: float = 0.0


class PlateBBox(BaseModel):
    x: float
    y: float
    w: float
    h: float


class PlateRead(BaseModel):
    plate: str | None = None
    plate_formatted: str | None = None
    country: str | None = None
    plate_format: str | None = None
    valid_format: bool = False
    brand: str | None = None
    model: str | None = None
    color: str | None = None
    confidence: float = 0.0
    method: str = "none"  # "vlm", "ocr", "vlm+ocr", "none"
    bbox: PlateBBox | None = None
    notes: list[str] = Field(default_factory=list)


def _fix_spanish_modern_slots(raw7: str) -> str:
    """Fix unambiguous OCR confusions in NNNNLLL Spanish plates (e.g. O->0 or I->1 in the 4 digit slots)."""
    if len(raw7) != 7:
        return raw7
    digit_map = {"O": "0", "Q": "0", "D": "0", "I": "1"}
    d_part = "".join(digit_map.get(ch, ch) for ch in raw7[:4])
    l_part = raw7[4:]
    cand = d_part + l_part
    return cand if SPANISH_MODERN_RE.match(cand) else raw7


def parse_plate_candidate(raw: str) -> tuple[str, str, str, str | None, bool] | None:
    """Parse a raw string into (normalized, formatted, format_name, country, valid_format) or None."""
    if not raw:
        return None
    cleaned = re.sub(r"[^A-Z0-9]", " ", raw.upper()).strip()
    if not cleaned:
        return None
    tokens = cleaned.split()
    # Strip leading EU country badge token ("E 8958 NBR", "AND L1234", "F AB 123 CD")
    country_hint = None
    if len(tokens) >= 2 and tokens[0] in {"E", "ES", "ESP", "F", "FR", "AND", "AD", "P", "PT", "D", "I", "GB", "UK"}:
        badge = tokens[0]
        rest_joined = "".join(tokens[1:])
        if len(rest_joined) >= 5:
            country_hint = {"E": "ES", "ES": "ES", "ESP": "ES", "F": "FR", "FR": "FR", "AND": "AD", "AD": "AD", "P": "PT", "PT": "PT"}.get(badge, badge)
            tokens = tokens[1:]

    joined = normalize_plate("".join(tokens))
    # Also check if 'E' was glued onto a 7-char Spanish plate ("E8958NBR")
    if len(joined) == 8 and joined.startswith("E") and SPANISH_MODERN_RE.match(_fix_spanish_modern_slots(joined[1:])):
        joined = joined[1:]
        country_hint = country_hint or "ES"

    fixed_es = _fix_spanish_modern_slots(joined)
    m = SPANISH_MODERN_RE.match(fixed_es)
    if m:
        return fixed_es, f"{m.group(1)} {m.group(2)}", "es_modern", country_hint or "ES", True

    m = FRENCH_SIV_RE.match(joined)
    if m:
        return joined, f"{m.group(1)}-{m.group(2)}-{m.group(3)}", "fr_siv", country_hint or "FR", True

    m = ANDORRA_RE.match(joined)
    if m:
        return joined, f"{m.group(1)}{m.group(2)}", "andorra", country_hint or "AD", True

    m = SPANISH_PROV_RE.match(joined)
    if m and (len(m.group(3)) >= 1 or len(m.group(1)) >= 1) and 5 <= len(joined) <= 8:
        parts = [p for p in (m.group(1), m.group(2), m.group(3)) if p]
        return joined, " ".join(parts), "es_provincial", country_hint or "ES", True

    m = PORTUGAL_RE.match(joined)
    if m:
        return joined, f"{joined[:2]}-{joined[2:4]}-{joined[4:]}", "portugal", country_hint or "PT", True

    # Generic fallback: must contain both letters and digits, 5..8 chars, and not look like a tyre size ("20555R16")
    if 5 <= len(joined) <= 8 and any(c.isdigit() for c in joined) and any(c.isalpha() for c in joined):
        if re.match(r"^\d{5}[RZB]\d{2}$", joined):  # tyre size like 205/55R16 -> 20555R16
            return None
        return joined, joined, "generic_eu", country_hint, False
    return None


def detect_plate_region(bgr: np.ndarray) -> tuple[Image.Image, PlateBBox, bool] | None:
    """Locate licence plate rectangle in BGR image. Returns (enhanced_crop_pil, normalized_bbox, has_eu_band)."""
    h, w = bgr.shape[:2]
    if min(h, w) < 80:
        return None
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)

    # 1. Look for blue EU euroband on the left of a bright white/grey plate rectangle
    blue = cv2.inRange(hsv, np.array([98, 95, 55], np.uint8), np.array([136, 255, 255], np.uint8))
    k_b = cv2.getStructuringElement(cv2.MORPH_RECT, (3, 5))
    blue = cv2.morphologyEx(blue, cv2.MORPH_OPEN, k_b)
    cnts_b, _ = cv2.findContours(blue, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    best_box: tuple[int, int, int, int, bool, float] | None = None
    for c in sorted(cnts_b, key=cv2.contourArea, reverse=True)[:10]:
        bx, by, bw, bh = cv2.boundingRect(c)
        if bh < 12 or bw < 4 or not (1.2 <= bh / max(bw, 1) <= 5.5):
            continue
        # A standard 520x110 mm EU plate is ~13x the ~40 mm blue euroband width; add generous right margin
        px0 = max(0, bx - int(0.5 * bw))
        px1 = min(w, bx + int(15.0 * bw))
        py0 = max(0, by - int(0.35 * bh))
        py1 = min(h, by + int(1.35 * bh))
        pw, ph = px1 - px0, py1 - py0
        if pw < 50 or not (2.4 <= pw / max(ph, 1) <= 6.8):
            continue
        roi_g = gray[py0:py1, bx + bw : px1]
        if roi_g.size < 200:
            continue
        bright_frac = float((roi_g > 135).mean())
        gx = np.abs(cv2.Sobel(roi_g, cv2.CV_32F, 1, 0, ksize=3))
        stroke_score = float(np.percentile(gx, 90))
        if bright_frac >= 0.42 and stroke_score >= 65.0:
            score = bright_frac * stroke_score * 2.0
            if best_box is None or score > best_box[5]:
                best_box = (px0, py0, pw, ph, True, score)

    # 2. Fallback: morphological horizontal stroke cluster inside bright rectangular plate
    if best_box is None:
        rect_k = cv2.getStructuringElement(cv2.MORPH_RECT, (max(13, w // 35), 3))
        blackhat = cv2.morphologyEx(gray, cv2.MORPH_BLACKHAT, rect_k)
        grad_x = np.abs(cv2.Sobel(blackhat, cv2.CV_32F, 1, 0, ksize=3))
        grad_u8 = cv2.normalize(grad_x, None, 0, 255, cv2.NORM_MINMAX).astype(np.uint8)
        _, th = cv2.threshold(cv2.GaussianBlur(grad_u8, (5, 5), 0), 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        th = cv2.morphologyEx(th, cv2.MORPH_CLOSE, rect_k)
        cnts, _ = cv2.findContours(th, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for c in sorted(cnts, key=cv2.contourArea, reverse=True)[:15]:
            x, y, pw, ph = cv2.boundingRect(c)
            aspect = pw / max(ph, 1)
            if pw < 65 or ph < 14 or pw > 0.85 * w or not (2.6 <= aspect <= 6.5):
                continue
            roi_g = gray[y : y + ph, x : x + pw]
            roi_s = hsv[y : y + ph, x : x + pw, 1]
            if float((roi_g > 140).mean()) < 0.45 or float(np.median(roi_s)) > 65.0:
                continue
            score = float(pw * ph) * float((roi_g > 140).mean())
            if best_box is None or score > best_box[5]:
                pad_x, pad_y = int(0.08 * pw), int(0.22 * ph)
                nx0, ny0 = max(0, x - pad_x), max(0, y - pad_y)
                nx1, ny1 = min(w, x + pw + pad_x), min(h, y + ph + pad_y)
                best_box = (nx0, ny0, nx1 - nx0, ny1 - ny0, False, score)

    if best_box is None:
        return None
    x0, y0, pw, ph, has_eu, _ = best_box
    crop_bgr = bgr[y0 : y0 + ph, x0 : x0 + pw]
    if crop_bgr.shape[1] < 360:
        s = 360.0 / max(1, crop_bgr.shape[1])
        crop_bgr = cv2.resize(crop_bgr, (int(round(crop_bgr.shape[1] * s)), int(round(crop_bgr.shape[0] * s))), interpolation=cv2.INTER_CUBIC)
    lab = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2LAB)
    l, a, b = cv2.split(lab)
    l = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(6, 4)).apply(l)
    crop_rgb = cv2.cvtColor(cv2.merge((l, a, b)), cv2.COLOR_LAB2RGB)
    bbox = PlateBBox(
        x=round(x0 / w, 4),
        y=round(y0 / h, 4),
        w=round(pw / w, 4),
        h=round(ph / h, 4),
    )
    return Image.fromarray(crop_rgb), bbox, has_eu


_SWIFT_VISION_SCRIPT = """
import Foundation
import Vision
import AppKit

for path in CommandLine.arguments.dropFirst() {
    guard let img = NSImage(contentsOfFile: path),
          let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { continue }
    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.usesLanguageCorrection = false
    try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
    for obs in req.results ?? [] {
        if let top = obs.topCandidates(1).first {
            print("\\(String(format: "%.3f", top.confidence))\\t\\(top.string)")
        }
    }
}
"""


def _apple_vision_ocr(images: list[str | Image.Image]) -> list[tuple[float, str]]:
    """Run native macOS Vision framework OCR if available (0 API keys, ~0.4s)."""
    if sys.platform != "darwin" or shutil.which("swift") is None:
        return []
    tmp_files: list[str] = []
    paths: list[str] = []
    try:
        for item in images:
            if isinstance(item, Image.Image):
                fd, tpath = tempfile.mkstemp(suffix=".jpg")
                os.close(fd)
                item.save(tpath, format="JPEG", quality=92)
                tmp_files.append(tpath)
                paths.append(tpath)
            else:
                paths.append(str(item))
        proc = subprocess.run(
            ["swift", "-e", _SWIFT_VISION_SCRIPT, *paths],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        out: list[tuple[float, str]] = []
        for line in proc.stdout.splitlines():
            if "\t" in line:
                c_str, txt = line.split("\t", 1)
                try:
                    out.append((float(c_str), txt.strip()))
                except ValueError:
                    pass
        return out
    except Exception:
        return []
    finally:
        for f in tmp_files:
            try:
                os.unlink(f)
            except OSError:
                pass


def read(image_path: Path | str, use_vlm: bool = True) -> PlateRead:
    """Read licence plate and vehicle info from a car/plate image."""
    image_path = Path(image_path)
    pil_full = ImageOps.exif_transpose(Image.open(image_path)).convert("RGB")
    bgr_full = cv2.cvtColor(np.array(pil_full), cv2.COLOR_RGB2BGR)
    det = detect_plate_region(bgr_full)
    crop_pil = det[0] if det else None
    bbox = det[1] if det else None
    has_eu = det[2] if det else False

    result = PlateRead(bbox=bbox)
    vlm_err: str | None = None

    if use_vlm:
        vlm_inputs: list = [pil_full, crop_pil] if crop_pil is not None else [pil_full]
        try:
            raw = vlm.ask_images(PROMPT, vlm_inputs, schema=_VLMPlate)
            vp = _VLMPlate.model_validate(raw)
            result.brand = vp.brand
            result.model = vp.model
            result.color = vp.color
            result.country = vp.country
            if vp.plate:
                parsed = parse_plate_candidate(vp.plate)
                if parsed:
                    norm, fmt, pfmt, ctry, is_valid = parsed
                    result.plate = norm
                    result.plate_formatted = fmt
                    result.plate_format = pfmt
                    result.country = ctry or result.country
                    result.valid_format = is_valid
                    result.confidence = round(vp.confidence if is_valid else min(vp.confidence, 0.55), 2)
                    result.method = "vlm"
                else:
                    norm = normalize_plate(vp.plate)
                    if norm:
                        result.plate = norm
                        result.plate_formatted = vp.plate.strip().upper()
                        result.confidence = round(min(vp.confidence, 0.5), 2)
                        result.method = "vlm"
        except Exception as e:
            vlm_err = str(e)

    # Run local Vision OCR when VLM was skipped, failed, missed the plate, or returned an non-standard format
    if not result.valid_format:
        ocr_inputs: list[str | Image.Image] = [str(image_path)]
        if crop_pil is not None:
            ocr_inputs.append(crop_pil)
        ocr_lines = _apple_vision_ocr(ocr_inputs)
        best_ocr: tuple[float, tuple[str, str, str, str | None, bool], str] | None = None
        for conf, txt in ocr_lines:
            parsed = parse_plate_candidate(txt)
            if parsed is None:
                continue
            rank = (1.0 if parsed[4] else 0.4) * max(conf, 0.5)
            if best_ocr is None or rank > best_ocr[0]:
                best_ocr = (rank, parsed, txt)
        if best_ocr is not None:
            _, (norm, fmt, pfmt, ctry, is_valid), _ = best_ocr
            if result.plate is None or (is_valid and not result.valid_format):
                prev_method = result.method
                result.plate = norm
                result.plate_formatted = fmt
                result.plate_format = pfmt
                result.country = ctry or result.country or ("ES" if has_eu and pfmt.startswith("es_") else None)
                result.valid_format = is_valid
                base_conf = min(0.98, best_ocr[0] * (0.98 if crop_pil is not None else 0.92))
                result.confidence = round(base_conf if is_valid else min(base_conf, 0.55), 2)
                result.method = "vlm+ocr" if prev_method == "vlm" else "ocr"
                if vlm_err and use_vlm:
                    result.notes.append("Matrícula leída con OCR local (VLM no disponible para marca/modelo)")

    if result.plate is None:
        if vlm_err:
            result.notes.append(f"No se pudo usar VLM ({vlm_err})")
        result.notes.append("No se detectó una matrícula legible en la imagen")
    elif not result.valid_format:
        result.notes.append("Formato de matrícula no estándar o extranjera: conviene revisar")

    return result
