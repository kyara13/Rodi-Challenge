#!/usr/bin/env python3
"""Rodi Vision · Image Autocorrection Script (Levels 1, 2 & 3).

Exclusively processes image files and outputs structured, self-describing JSON reports:
  - Level 1: Licence plate recognition (+ vehicle brand/model/colour when visible)
  - Level 2: Tyre sidewall specification & ETRTO decoding (with 360° polar unwrapping)
  - Level 3: Tyre groove depth measurement in mm (inner/center/outer + traffic-light status)

Usage examples:
  python grades.py --level 1 --input plate_photos/    --out out/l1
  python grades.py --level 2 --input sidewall_photos/ --out out/l2
  python grades.py --level 3 --input groove_photos/   --out out/l3
  python grades.py photos_dir_or_files...             --out out/auto   # auto-detects L1/L2/L3 per image
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import traceback
from datetime import datetime
from pathlib import Path
from typing import Literal

import cv2
from dotenv import load_dotenv
from pydantic import BaseModel

load_dotenv()

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".heic", ".heif", ".tif", ".tiff"}
IGNORED_STEM_SUFFIXES = ("_debug", "_check", "_l3")

LEVEL_META = {
    1: {
        "name": "plate_number",
        "title": "Level 1 · Licence Plate Recognition",
        "description": "Reads the vehicle licence plate (and brand/model/colour when visible) from an image.",
    },
    2: {
        "name": "tire_sidewall",
        "title": "Level 2 · Tyre Sidewall Reading",
        "description": "Reads and decodes tyre sidewall markings (size, load in kg, max speed, brand/model, DOT).",
    },
    3: {
        "name": "tire_groove",
        "title": "Level 3 · Tyre Groove Depth Measurement",
        "description": "Measures tread groove depth in mm across inner, center and outer zones and assigns traffic-light status.",
    },
}

SEMAPHORE_MAP = {
    "ilegal": ("red", "Ilegal (< 1,6 mm): sustituir neumático de inmediato"),
    "cambiar": ("orange", "Cambiar (1,6 – 3,0 mm): dibujo bajo, cambio recomendado"),
    "planificar": ("yellow", "Planificar (3,0 – 4,0 mm): planificar cambio próximamente"),
    "correcto": ("green", "Correcto (>= 4,0 mm): profundidad de dibujo adecuada"),
}

ZONE_ORDER = [
    ("inner", "interior", "int", "in", "i"),
    ("center", "centre", "centro", "cen", "mid", "c"),
    ("outer", "exterior", "ext", "out", "e", "o"),
]
EXPLICIT_ZONE_WORDS = {
    "inner", "interior", "int",
    "center", "centre", "centro", "cen", "mid",
    "outer", "exterior", "ext",
}


class _ImageKind(BaseModel):
    kind: Literal["plate", "sidewall", "groove"]


def is_valid_image(path: Path) -> bool:
    if not path.is_file() or path.name.startswith("."):
        return False
    if path.suffix.lower() not in IMAGE_EXTENSIONS:
        return False
    stem_low = path.stem.lower()
    return not any(stem_low.endswith(sfx) for sfx in IGNORED_STEM_SUFFIXES)


def collect_images_in_dir(folder: Path) -> list[Path]:
    return sorted(p for p in folder.iterdir() if is_valid_image(p))


def validate_image_inputs(paths: list[Path]) -> list[Path]:
    """Ensure inputs exist and only images (or folders containing images) are processed."""
    resolved: list[Path] = []
    for p in paths:
        if not p.exists():
            raise ValueError(f"Input path does not exist: {p}")
        if p.is_file():
            if not is_valid_image(p):
                raise ValueError(
                    f"Unsupported non-image file '{p.name}'. Levels 1, 2 and 3 exclusively accept image files "
                    f"({', '.join(sorted(IMAGE_EXTENSIONS))})."
                )
            resolved.append(p)
        elif p.is_dir():
            resolved.append(p)
    if not resolved:
        raise ValueError("No input paths provided.")
    return resolved


def zone_sort_key(p: Path) -> tuple[int, str]:
    tokens = [t for t in re.split(r"[_\-\s]+", p.stem.lower()) if t]
    check_tokens = tokens if len(tokens) > 1 else [t for t in tokens if len(t) > 1]
    for idx, words in enumerate(ZONE_ORDER):
        if any(t in words for t in check_tokens):
            return (idx, p.stem.lower())
    return (9, p.stem.lower())


def has_zone_token(p: Path) -> bool:
    tokens = [t for t in re.split(r"[_\-\s]+", p.stem.lower()) if t]
    if len(tokens) <= 1:
        return any(t in EXPLICIT_ZONE_WORDS for t in tokens)
    all_zone_words = {w for grp in ZONE_ORDER for w in grp}
    return any(t in all_zone_words for t in tokens)


def strip_zone_from_stem(p: Path) -> str:
    tokens = [t for t in re.split(r"[_\-\s]+", p.stem) if t]
    all_zone_words = {w for grp in ZONE_ORDER for w in grp}
    if len(tokens) <= 1:
        kept = [t for t in tokens if t.lower() not in EXPLICIT_ZONE_WORDS]
    else:
        kept = [t for t in tokens if t.lower() not in all_zone_words]
    return "_".join(kept) or p.stem


def group_level3_inputs(inputs: list[Path]) -> list[tuple[str, list[Path]]]:
    """Smart grouping for Level 3 groove images:
    - Subfolders -> 1 tyre per subfolder (up to 3 zone photos).
    - Zone-named images (e.g. tyre1_inner.jpg, tyre1_center.jpg, tyre1_outer.jpg) -> grouped by tyre prefix.
    - Loose unnamed groove images:
      * If 1..3 loose unnamed images belong to the same folder/batch, combine them as a single tyre's zones
        (inner/center/outer) while still reporting every individual photo's measurement.
      * If >3 loose unnamed images are present, grade each photo individually so no photo is ever dropped.
    """
    items: list[tuple[str, list[Path]]] = []
    loose_files: list[Path] = []

    for inp in inputs:
        if inp.is_file():
            loose_files.append(inp)
        elif inp.is_dir():
            # 1. Subfolders inside directory
            for sub in sorted(d for d in inp.iterdir() if d.is_dir() and not d.name.startswith(".") and d.name != "debug"):
                sub_imgs = collect_images_in_dir(sub)
                if sub_imgs:
                    items.append((sub.name, sorted(sub_imgs, key=zone_sort_key)))
            # 2. Images directly inside directory
            dir_imgs = collect_images_in_dir(inp)
            if dir_imgs:
                items.extend(_group_loose_groove_photos(dir_imgs, default_group_name=inp.name if inp.name not in {".", ""} else "tyre_01"))

    if loose_files:
        items.extend(_group_loose_groove_photos(loose_files, default_group_name=loose_files[0].stem if len(loose_files) == 1 else "tyre_grooves"))

    return items


def _group_loose_groove_photos(photos: list[Path], default_group_name: str) -> list[tuple[str, list[Path]]]:
    named_groups: dict[str, list[Path]] = {}
    unnamed: list[Path] = []
    for p in photos:
        if has_zone_token(p):
            named_groups.setdefault(strip_zone_from_stem(p), []).append(p)
        else:
            unnamed.append(p)

    out: list[tuple[str, list[Path]]] = []
    for gname, gpaths in sorted(named_groups.items()):
        out.append((gname, sorted(gpaths, key=zone_sort_key)))

    if len(unnamed) == 1:
        out.append((unnamed[0].stem, unnamed))
    elif 2 <= len(unnamed) <= 3:
        gname = default_group_name
        existing = {n for n, _ in out}
        if gname in existing:
            gname = f"{gname}_tread"
        out.append((gname, unnamed))
    elif len(unnamed) > 3:
        for p in sorted(unnamed):
            out.append((p.stem, [p]))
    return out


def classify_image_level(path: Path, use_vlm: bool = True) -> int:
    """Auto-detect whether an image belongs to Level 1 (plate), Level 2 (sidewall), or Level 3 (groove)."""
    from business.analyzers import plate_reader
    from rodi import level2, level3, vlm

    # 1. Fast bimetallic 1 € coin-in-groove CV check (zero API calls, sub-second)
    groove = level3.read_groove(str(path))
    if groove is not None and groove.confidence >= 0.55:
        return 3

    # 2. Fast local OCR check for a valid European licence plate
    ocr_lines = plate_reader._apple_vision_ocr([str(path)])
    for conf, txt in ocr_lines:
        parsed = plate_reader.parse_plate_candidate(txt)
        if parsed is not None and parsed[4] and conf >= 0.65:
            return 1

    # 3. Full-wheel annular rubber circle check for tyre sidewall
    bgr = cv2.imread(str(path))
    if bgr is not None and level2.detect_tyre_circle(bgr) is not None:
        return 2

    # 4. VLM classification for partial/ambiguous shots (e.g. coinless groove or close-up sidewall arc)
    if use_vlm and (os.getenv("GEMINI_API_KEY") or os.getenv("OPENAI_API_KEY")):
        try:
            ans = vlm.ask_images(
                "Classify this workshop image into exactly one category:\n"
                "- 'plate': car or vehicle licence plate\n"
                "- 'sidewall': tyre sidewall markings (size like 205/55R16, brand, DOT)\n"
                "- 'groove': close-up of tyre tread grooves (often with a coin or depth gauge)",
                [str(path)],
                schema=_ImageKind,
            )
            kind = ans.get("kind")
            if kind == "plate":
                return 1
            if kind == "sidewall":
                return 2
            if kind == "groove":
                return 3
        except Exception:
            pass

    # 5. Plate region geometry check / filename hint fallback
    if bgr is not None and plate_reader.detect_plate_region(bgr) is not None:
        return 1
    low = path.stem.lower()
    if any(k in low for k in ("plate", "matric", "cotxe", "car")):
        return 1
    if any(k in low for k in ("groove", "tread", "banda", "dibuix", "coin", "inner", "center", "outer")):
        return 3
    return 2


def evaluate_level1_plate(image_path: Path, use_vlm: bool = True) -> tuple[dict, str, str, float, list[str]]:
    """Run Level 1 (plate recognition) on one image."""
    from business.analyzers import plate_reader

    r = plate_reader.read(image_path, use_vlm=use_vlm)
    vehicle_bits = [x for x in (r.brand, r.model, f"({r.color})" if r.color else None) if x]
    vehicle_str = f" · {' '.join(vehicle_bits)}" if vehicle_bits else ""
    if r.plate:
        status = "ok" if r.valid_format else "partial"
        ctry = f" [{r.country}]" if r.country else ""
        summary = f"Matrícula detectada: {r.plate_formatted or r.plate}{ctry}{vehicle_str}"
    else:
        status = "partial"
        summary = "No se pudo leer la matrícula con claridad en la imagen"

    payload = {
        "element": "vehicle_plate",
        "image": image_path.name,
        "plate": r.plate,
        "plate_formatted": r.plate_formatted,
        "country": r.country,
        "plate_format": r.plate_format,
        "valid_format": r.valid_format,
        "vehicle": {
            "brand": r.brand,
            "model": r.model,
            "color": r.color,
        },
        "bbox": r.bbox.model_dump() if r.bbox else None,
        "method": r.method,
        "confidence": r.confidence,
    }
    return payload, status, summary, r.confidence, list(r.notes)


def evaluate_level2_sidewall(image_path: Path, use_vlm: bool = True) -> tuple[dict, str, str, float, list[str]]:
    """Run Level 2 (tyre sidewall reading & ETRTO decoding) on one image."""
    from rodi.level1 import explain
    from rodi.level2 import read_sidewall
    from rodi.schemas import TyreSpec

    if use_vlm:
        spec = read_sidewall(str(image_path), reads=1)
    else:
        spec = TyreSpec(notes=["Lectura de flanco requiere modelo de visión (configura GEMINI_API_KEY en .env y quita --no-vlm)"])

    size_str = None
    if spec.width_mm and spec.aspect_ratio and spec.rim_in:
        prefix = spec.prefix or ""
        cons = spec.construction or "R"
        comm = "C" if spec.commercial else ""
        size_str = f"{prefix}{spec.width_mm}/{spec.aspect_ratio} {cons}{spec.rim_in}{comm}"

    load_speed = None
    if spec.load_index and spec.speed_symbol:
        dual = f"/{spec.load_index_dual}" if spec.load_index_dual else ""
        load_speed = f"{spec.load_index}{dual}{spec.speed_symbol}"

    has_size = size_str is not None
    has_any = any(v is not None for v in (spec.width_mm, spec.load_index, spec.brand, spec.dot_year, spec.dot_code))
    status = "ok" if has_size else ("partial" if has_any else "error")

    headline_parts = [
        p
        for p in (
            " ".join(x for x in (spec.brand, spec.model) if x) or None,
            size_str,
            f"{load_speed} ({spec.load_kg} kg, {spec.max_speed_kmh} km/h)" if load_speed else None,
            f"DOT {spec.dot_week:02d}/{spec.dot_year} ({spec.age_years} años)"
            if (spec.dot_week and spec.dot_year)
            else spec.dot_code,
        )
        if p
    ]
    summary = (
        "Flanco leído: " + " · ".join(headline_parts)
        if headline_parts
        else "No se pudieron extraer las marcas del flanco (verifica GEMINI_API_KEY o nitidez de la foto)"
    )

    payload = {
        "element": "tire_sidewall",
        "image": image_path.name,
        "raw_text": spec.raw_text,
        "size": size_str,
        "width_mm": spec.width_mm,
        "aspect_ratio": spec.aspect_ratio,
        "construction": spec.construction,
        "rim_inches": spec.rim_in,
        "rim_in": spec.rim_in,
        "prefix": spec.prefix,
        "commercial": bool(spec.commercial) if spec.commercial is not None else False,
        "load_index": spec.load_index,
        "load_kg": spec.load_kg,
        "load_index_dual": spec.load_index_dual,
        "load_kg_dual": spec.load_kg_dual,
        "speed_rating": spec.speed_symbol,
        "speed_symbol": spec.speed_symbol,
        "speed_kmh": spec.max_speed_kmh,
        "max_speed_kmh": spec.max_speed_kmh,
        "brand": spec.brand,
        "model": spec.model,
        "mounting_side": spec.mounting_side,
        "dot_week": spec.dot_week,
        "dot_year": spec.dot_year,
        "age_years": spec.age_years,
        "dot": {
            "code": spec.dot_code,
            "week": spec.dot_week,
            "year": spec.dot_year,
            "age_years": spec.age_years,
            "age_status": spec.age_status,
        },
        "flags": {
            "extra_load": bool(spec.extra_load),
            "winter": bool(spec.winter),
            "runflat": bool(spec.runflat),
        },
        "explanations": explain(spec),
        "confidence": spec.confidence,
    }
    return payload, status, summary, spec.confidence, list(spec.notes)


def _wear_code(inner: float | None, center: float | None, outer: float | None) -> str | None:
    if None in (inner, center, outer):
        return None
    edges = (inner + outer) / 2.0
    if center - edges > 0.8:
        return "edges"
    if edges - center > 0.8:
        return "center"
    if outer - inner > 0.8:
        return "inner"
    if inner - outer > 0.8:
        return "outer"
    return "even"


def evaluate_level3_groove(
    image_paths: list[Path], out_dir: Path, use_vlm: bool = True
) -> tuple[dict, str, str, float, list[str]]:
    """Run Level 3 (tread groove depth measurement) on 1..3 zone images of a tyre."""
    from rodi import level3, level4

    debug_dir = out_dir / "debug"
    debug_dir.mkdir(parents=True, exist_ok=True)

    paths_used = image_paths[:3]
    per_photo: list[dict] = []
    assigned = level3.assign_zones([str(p) for p in paths_used]) if len(paths_used) > 1 else [("center_mm", str(paths_used[0]))]

    for zone_key_name, p_str in assigned:
        p_obj = Path(p_str)
        dbg_file = debug_dir / f"{p_obj.stem}_l3.jpg"
        reading = level3.read_groove(p_str, str(dbg_file))
        zone_short = zone_key_name.removesuffix("_mm") if len(paths_used) > 1 else "single"
        if reading is not None:
            d_clip = round(min(max(float(reading.depth_mm), 0.0), 10.0), 1)
            st = level4.status_for(d_clip)
            per_photo.append({
                "zone": zone_short,
                "image": p_obj.name,
                "depth_mm": d_clip,
                "status": st,
                "semaphore": SEMAPHORE_MAP[st][0] if st in SEMAPHORE_MAP else None,
                "method": "cv",
                "confidence": round(float(reading.confidence), 2),
                "voters_mm": reading.voters_mm or None,
                "debug_image": f"debug/{dbg_file.name}" if dbg_file.exists() else None,
            })
        else:
            per_photo.append({
                "zone": zone_short,
                "image": p_obj.name,
                "depth_mm": None,
                "status": None,
                "semaphore": None,
                "method": "none",
                "confidence": 0.0,
                "voters_mm": None,
                "debug_image": None,
            })

    tread = level3.measure_tread([str(p) for p in paths_used], use_vlm=use_vlm, debug_dir=str(debug_dir))
    # Backfill per_photo if VLM filled any missing zone
    zone_val_map = {"inner": tread.inner_mm, "center": tread.center_mm, "outer": tread.outer_mm, "single": tread.center_mm}
    for entry in per_photo:
        if entry["depth_mm"] is None and zone_val_map.get(entry["zone"]) is not None:
            v = zone_val_map[entry["zone"]]
            st = level4.status_for(v)
            entry["depth_mm"] = v
            entry["status"] = st
            entry["semaphore"] = SEMAPHORE_MAP[st][0] if st in SEMAPHORE_MAP else None
            entry["method"] = "vlm"
            entry["confidence"] = 0.3

    vals = [v for v in (tread.inner_mm, tread.center_mm, tread.outer_mm) if v is not None]
    min_mm = min(vals) if vals else None
    mean_mm = round(sum(vals) / len(vals), 1) if vals else None
    tyre_status = level4.status_for(min_mm)
    sem_color, sem_rec = SEMAPHORE_MAP.get(tyre_status, (None, None))
    wear_code = _wear_code(tread.inner_mm, tread.center_mm, tread.outer_mm)
    wear_text = level4.wear_pattern(tread)
    rem_km = level4.remaining_km(tread)

    if min_mm is not None:
        status = "ok" if len(vals) == 3 and tread.confidence >= 0.5 else "partial"
        if len(paths_used) == 1:
            summary = f"Profundidad medida: {min_mm:.1f} mm · Estado: {tyre_status.upper()}"
        else:
            summary = (
                f"Profundidad (mm) — interior: {tread.inner_mm}, centro: {tread.center_mm}, exterior: {tread.outer_mm} "
                f"(mín {min_mm:.1f} mm) · Estado: {tyre_status.upper()}"
            )
    else:
        status = "error"
        summary = "No se pudo medir la profundidad del surco (moneda no detectada)"

    payload = {
        "element": "tire_tread",
        "images": [p.name for p in paths_used],
        "depth_mm": {
            "inner": tread.inner_mm,
            "center": tread.center_mm,
            "outer": tread.outer_mm,
        },
        "inner_mm": tread.inner_mm,
        "center_mm": tread.center_mm,
        "outer_mm": tread.outer_mm,
        "min_depth_mm": min_mm,
        "mean_depth_mm": mean_mm,
        "status": tyre_status,
        "semaphore": sem_color,
        "recommendation": sem_rec,
        "wear_pattern": wear_code,
        "wear_explanation": wear_text,
        "remaining_km_estimate": rem_km,
        "measurements": per_photo,
        "method": tread.method,
        "confidence": tread.confidence,
    }
    return payload, status, summary, tread.confidence, list(tread.notes)


def build_record(
    item_name: str,
    level: int,
    input_images: list[Path],
    out_dir: Path,
    use_vlm: bool,
) -> dict:
    meta = LEVEL_META[level]
    record = {
        "project": "Rodi Vision",
        "schema_version": "2.0",
        "generated_at": datetime.now().astimezone().isoformat(timespec="seconds"),
        "level": level,
        "level_name": meta["name"],
        "level_title": meta["title"],
        "description": meta["description"],
        "item": item_name,
        "input_images": [p.name for p in input_images],
        "status": "error",
        "summary": "",
        "confidence": 0.0,
        "result": None,
        "warnings": [],
        "error": None,
    }
    try:
        if level == 1:
            payload, st, summary, conf, notes = evaluate_level1_plate(input_images[0], use_vlm=use_vlm)
        elif level == 2:
            payload, st, summary, conf, notes = evaluate_level2_sidewall(input_images[0], use_vlm=use_vlm)
        elif level == 3:
            payload, st, summary, conf, notes = evaluate_level3_groove(input_images, out_dir=out_dir, use_vlm=use_vlm)
        else:
            raise ValueError(f"Unsupported level {level}: only levels 1, 2 and 3 are supported.")
        record["result"] = payload
        record["status"] = st
        record["summary"] = summary
        record["confidence"] = conf
        record["warnings"] = notes
        if st == "error" and notes:
            record["error"] = notes[0]
    except Exception as e:
        record["status"] = "error"
        record["summary"] = f"Error procesando {item_name}: {e}"
        record["error"] = f"{type(e).__name__}: {e}"
        traceback.print_exc(file=sys.stderr)
    return record


def plan_tasks(level: int | Literal["auto"], inputs: list[Path], use_vlm: bool) -> list[tuple[int, str, list[Path]]]:
    """Build ordered list of (level_num, item_name, image_paths) tasks exclusively from images."""
    validated = validate_image_inputs(inputs)

    if level in (1, 2):
        imgs: list[Path] = []
        for p in validated:
            imgs.extend([p] if p.is_file() else collect_images_in_dir(p))
        if not imgs:
            raise ValueError(f"No valid image files found in: {', '.join(str(p) for p in inputs)}")
        return [(int(level), img.stem, [img]) for img in imgs]

    if level == 3:
        grouped = group_level3_inputs(validated)
        if not grouped:
            raise ValueError(f"No valid image files found in: {', '.join(str(p) for p in inputs)}")
        return [(3, name, paths) for name, paths in grouped]

    # Auto mode: classify every image into L1 (plate), L2 (sidewall), or L3 (groove), then group L3 smartly
    all_imgs: list[Path] = []
    sub_groove_tasks: list[tuple[int, str, list[Path]]] = []
    for p in validated:
        if p.is_file():
            all_imgs.append(p)
        elif p.is_dir():
            all_imgs.extend(collect_images_in_dir(p))
            for sub in sorted(d for d in p.iterdir() if d.is_dir() and not d.name.startswith(".") and d.name != "debug"):
                sub_imgs = collect_images_in_dir(sub)
                if sub_imgs:
                    # Classify first image of subfolder to see if subfolder is a 3-zone tyre folder
                    sub_lvl = classify_image_level(sub_imgs[0], use_vlm=use_vlm)
                    if sub_lvl == 3:
                        sub_groove_tasks.append((3, sub.name, sorted(sub_imgs, key=zone_sort_key)))
                    else:
                        all_imgs.extend(sub_imgs)

    if not all_imgs and not sub_groove_tasks:
        raise ValueError(f"No valid image files found in: {', '.join(str(p) for p in inputs)}")

    tasks: list[tuple[int, str, list[Path]]] = []
    auto_grooves: list[Path] = []
    for img in all_imgs:
        detected_lvl = classify_image_level(img, use_vlm=use_vlm)
        if detected_lvl == 3:
            auto_grooves.append(img)
        else:
            tasks.append((detected_lvl, img.stem, [img]))

    tasks.extend(sub_groove_tasks)
    if auto_grooves:
        for gname, gpaths in _group_loose_groove_photos(auto_grooves, default_group_name="tyre_grooves"):
            tasks.append((3, gname, gpaths))

    tasks.sort(key=lambda t: (t[0], t[1]))
    return tasks


def run(
    level: int | Literal["auto"],
    inp: Path | list[Path],
    out: Path,
    use_vlm: bool = True,
) -> tuple[int, int, dict]:
    inputs = [inp] if isinstance(inp, Path) else list(inp)
    tasks = plan_tasks(level, inputs, use_vlm=use_vlm)

    # Support --out pointing to either a directory (writes <item>.json + summary.json) or a .json file
    if out.suffix.lower() == ".json":
        summary_file = out
        out_dir = out.parent / f"{out.stem}_items"
    else:
        out_dir = out
        summary_file = out_dir / "summary.json"
    out_dir.mkdir(parents=True, exist_ok=True)
    summary_file.parent.mkdir(parents=True, exist_ok=True)

    ok = failed = 0
    records: list[dict] = []
    used_names: set[str] = set()

    for lvl, item_name, img_paths in tasks:
        safe_name = item_name
        if safe_name in used_names:
            safe_name = f"l{lvl}_{item_name}"
        used_names.add(safe_name)

        t0 = time.time()
        print(f"  [L{lvl}] {safe_name} ({len(img_paths)} img) ...", end=" ", flush=True)
        rec = build_record(safe_name, lvl, img_paths, out_dir=out_dir, use_vlm=use_vlm)
        elapsed = round(time.time() - t0, 2)
        rec["elapsed_seconds"] = elapsed
        records.append(rec)

        item_json_path = out_dir / f"{safe_name}.json"
        item_json_path.write_text(json.dumps(rec, ensure_ascii=False, indent=2), encoding="utf-8")

        if rec["status"] in ("ok", "partial"):
            ok += 1
            print(f"{rec['status']} ({elapsed:.1f}s) -> {rec['summary']}", flush=True)
        else:
            failed += 1
            print(f"error ({elapsed:.1f}s) -> {rec['summary']}", flush=True)

    by_level = {
        "level_1_plate": sum(1 for r in records if r["level"] == 1),
        "level_2_sidewall": sum(1 for r in records if r["level"] == 2),
        "level_3_groove": sum(1 for r in records if r["level"] == 3),
    }
    summary_doc = {
        "project": "Rodi Vision",
        "report_type": "autocorrection_summary",
        "schema_version": "2.0",
        "generated_at": datetime.now().astimezone().isoformat(timespec="seconds"),
        "mode": f"level_{level}" if isinstance(level, int) else "auto",
        "levels_overview": {
            "1": "Licence plate recognition from vehicle image",
            "2": "Tyre sidewall markings & ETRTO decoding from tyre image",
            "3": "Tyre groove depth measurement (inner/center/outer mm + traffic-light status) from tread image(s)",
        },
        "counts": {
            "total_items": len(records),
            "ok": sum(1 for r in records if r["status"] == "ok"),
            "partial": sum(1 for r in records if r["status"] == "partial"),
            "error": sum(1 for r in records if r["status"] == "error"),
            "by_level": by_level,
        },
        "highlights": [
            {"level": r["level"], "item": r["item"], "status": r["status"], "summary": r["summary"]}
            for r in records
        ],
        "items": records,
    }
    summary_file.write_text(json.dumps(summary_doc, ensure_ascii=False, indent=2), encoding="utf-8")
    return ok, failed, summary_doc


def _parse_level_arg(val: str) -> int | Literal["auto"]:
    v = val.strip().lower()
    if v == "auto":
        return "auto"
    if v in {"1", "2", "3"}:
        return int(v)
    raise argparse.ArgumentTypeError("Level must be 1 (plate), 2 (sidewall), 3 (groove), or 'auto'.")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description="Rodi Vision image autocorrection script (Levels 1: plate, 2: sidewall, 3: groove)."
    )
    ap.add_argument(
        "paths",
        nargs="*",
        type=Path,
        help="Image file(s) or folder(s) to evaluate (alternative or addition to --input).",
    )
    ap.add_argument(
        "--level",
        "-l",
        default="auto",
        type=_parse_level_arg,
        help="1 = plate number, 2 = tyre sidewall, 3 = groove depth, auto = detect per image (default: auto).",
    )
    ap.add_argument(
        "--input",
        "-i",
        action="append",
        type=Path,
        default=[],
        help="Input image file or directory of images (can be passed multiple times).",
    )
    ap.add_argument(
        "--out",
        "-o",
        default=Path("out"),
        type=Path,
        help="Output directory for <item>.json + summary.json, or a .json file path (default: out).",
    )
    ap.add_argument(
        "--api-key",
        default=None,
        help="Optional GEMINI_API_KEY override (otherwise read from .env or environment).",
    )
    ap.add_argument(
        "--no-vlm",
        action="store_true",
        help="Run strictly with local computer vision / local OCR without external VLM API calls.",
    )
    ap.add_argument(
        "--print-json",
        action="store_true",
        help="Print the full summary JSON report to stdout after completion.",
    )
    args = ap.parse_args(argv)

    if args.api_key:
        os.environ["GEMINI_API_KEY"] = args.api_key

    all_inputs = [*args.input, *args.paths]
    if not all_inputs:
        ap.error("Provide at least one image file or folder via --input <path> or positional <path>.")

    try:
        ok, failed, summary_doc = run(args.level, all_inputs, args.out, use_vlm=not args.no_vlm)
    except ValueError as e:
        print(f"Error: {e}", file=sys.stderr)
        raise SystemExit(2) from e

    summary_target = args.out if args.out.suffix.lower() == ".json" else args.out / "summary.json"
    print(f"\nDone ({summary_doc['mode']}): {ok} succeeded, {failed} failed -> {summary_target}")
    if args.print_json:
        print(json.dumps(summary_doc, ensure_ascii=False, indent=2))
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
