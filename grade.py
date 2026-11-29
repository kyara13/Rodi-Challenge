"""Grading script: input files in, one JSON per item out.

  python grade.py --level 1 --input transcriptions.txt --out out/l1
  python grade.py --level 2 --input sidewall_photos/  --out out/l2
  python grade.py --level 3 --input tread_photos/     --out out/l3
  python grade.py --level 4 --input tyres.json        --out out/l4
  python grade.py --level 5 --input videos-360/       --out out/l5   (JSON + check-in sheet HTML per video)

See README.md "Output format" for the JSON of each level.
"""
import argparse
import json
import re
import sys
import traceback
from pathlib import Path

IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".heic"}
VIDEO_EXT = {".mp4", ".mov", ".webm", ".m4v"}
ZONE_ORDER = [("inner", "int"), ("center", "centre", "centro", "cen", "mid"), ("outer", "ext")]


def images_in(folder: Path) -> list[Path]:
    return sorted(p for p in folder.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_EXT)


def videos_in(folder: Path) -> list[Path]:
    return sorted(p for p in folder.iterdir() if p.is_file() and p.suffix.lower() in VIDEO_EXT)


def zone_key(p: Path):
    name = p.stem.lower()
    for i, words in enumerate(ZONE_ORDER):
        if any(re.search(rf"(^|[_\-\s]){w}", name) for w in words):
            return (i, name)
    return (9, name)


def level1_items(inp: Path):
    if inp.is_dir():
        for f in sorted(inp.glob("*.txt")):
            yield f.stem, f.read_text(encoding="utf-8-sig").strip()
    else:
        for i, line in enumerate(inp.read_text(encoding="utf-8-sig").splitlines(), 1):
            if line.strip():
                yield f"line_{i:03d}", line.strip()


ZONE_WORDS = {"inner", "interior", "int", "in", "i", "center", "centre", "centro", "cen", "mid", "c",
              "outer", "exterior", "ext", "out", "e", "o"}


def tyre_name(p: Path) -> str:
    """'tyre_01_inner' -> 'tyre_01'. Without a zone word the whole name is the tyre."""
    tokens = re.split(r"[_\-\s]+", p.stem)
    kept = [t for t in tokens if t.lower() not in ZONE_WORDS]
    if len(kept) == len(tokens):  # no zone word: 'car1_2' style -> group by everything but the last token
        kept = tokens[:-1] if len(tokens) > 1 else tokens
    return "_".join(kept) or p.stem


def level3_items(inp: Path):
    """One tyre per subfolder, plus loose images grouped by name without the zone word
    (tyre_01_inner.jpg + tyre_01_outer.jpg -> tyre_01), or a single image file."""
    if inp.is_file():
        yield inp.stem, [inp]
        return
    for d in sorted(d for d in inp.iterdir() if d.is_dir()):
        photos = images_in(d)
        if photos:
            yield d.name, sorted(photos, key=zone_key)
    groups: dict[str, list[Path]] = {}
    for p in images_in(inp):
        groups.setdefault(tyre_name(p), []).append(p)
    for name, paths in sorted(groups.items()):
        yield name, sorted(paths, key=zone_key)


def run(level: int, inp: Path, out: Path, use_vlm: bool) -> tuple[int, int]:
    out.mkdir(parents=True, exist_ok=True)
    if level == 1:
        from rodi.level1 import decode_tyre_text
        items = ((n, lambda t=t: decode_tyre_text(t), str(t)) for n, t in level1_items(inp))
    elif level == 2:
        from rodi.level2 import read_sidewall
        paths = images_in(inp) if inp.is_dir() else [inp]
        items = ((p.stem, lambda p=p: read_sidewall(str(p)), p.name) for p in paths)
    elif level == 3:
        from rodi.level3 import measure_tread
        items = ((n, lambda ps=ps: measure_tread([str(p) for p in ps], use_vlm=use_vlm), [p.name for p in ps])
                 for n, ps in level3_items(inp))
    elif level == 5:
        from rodi.level5 import inspect_video
        from rodi.render import checkin_html
        videos = videos_in(inp) if inp.is_dir() else [inp]

        def run_video(v):
            c = inspect_video(str(v), str(out / f"{v.stem}_frames"))
            (out / f"{v.stem}.html").write_text(checkin_html(c), encoding="utf-8")
            return c
        items = ((v.stem, lambda v=v: run_video(v), v.name) for v in videos)
    elif level == 4:
        from rodi.level4 import build_report
        from rodi.render import report_html
        from rodi.schemas import TyreResult
        json_files = sorted(p for p in inp.iterdir() if p.is_file() and p.suffix.lower() == ".json") if inp.is_dir() else [inp]

        def run_report(jf: Path):
            data = json.loads(jf.read_text(encoding="utf-8-sig"))
            raw_tyres = data["tyres"] if isinstance(data, dict) and "tyres" in data else data
            plate = data.get("plate") if isinstance(data, dict) else None
            tyres = [TyreResult.model_validate(t) for t in raw_tyres]
            report = build_report(tyres)
            (out / f"{jf.stem}.html").write_text(report_html(report, plate=plate), encoding="utf-8")
            return report

        items = ((jf.stem, lambda jf=jf: run_report(jf), jf.name) for jf in json_files)
    else:
        raise SystemExit(f"level {level} not supported here")

    ok = failed = 0
    import time
    for name, fn, source in items:
        t0 = time.time()
        print(f"  {name} ...", end=" ", flush=True)
        record = {"item": name, "level": level, "input": source, "result": None, "error": None}
        try:
            record["result"] = fn().model_dump()
            ok += 1
        except Exception as e:
            record["error"] = f"{type(e).__name__}: {e}"
            traceback.print_exc(file=sys.stderr)
            failed += 1
        (out / f"{name}.json").write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding="utf-8")
        print("error" if record["error"] else "ok", f"({time.time() - t0:.1f}s)", flush=True)
    return ok, failed


def main():
    ap = argparse.ArgumentParser(description="Rodi Vision grading script")
    ap.add_argument("--level", type=int, required=True, choices=[1, 2, 3, 4, 5])
    ap.add_argument("--input", required=True, type=Path)
    ap.add_argument("--out", default=Path("out"), type=Path)
    ap.add_argument("--no-vlm", action="store_true", help="level 3: classical CV only")
    a = ap.parse_args()
    if not a.input.exists():
        raise SystemExit(f"input not found: {a.input}")
    ok, failed = run(a.level, a.input, a.out, use_vlm=not a.no_vlm)
    print(f"level {a.level}: {ok} ok, {failed} failed -> {a.out}")


if __name__ == "__main__":
    main()
