"""Alias wrapper forwarding to grades.py (Levels 1: plate, 2: sidewall, 3: groove on images)."""
from pathlib import Path

from grades import (  # noqa: F401
    IMAGE_EXTENSIONS as IMAGE_EXT,
    collect_images_in_dir as images_in,
    group_level3_inputs,
    main,
    run as _grades_run,
)


def level3_items(inp: Path):
    return group_level3_inputs([Path(inp)])


def run(level: int | str, inp: Path | list[Path], out: Path, use_vlm: bool = True) -> tuple[int, int]:
    ok, failed, _ = _grades_run(level, inp, out, use_vlm=use_vlm)
    return ok, failed


if __name__ == "__main__":
    raise SystemExit(main())
