"""Script de corrección para Rodi: recibe imágenes y devuelve un JSON por elemento.

Uso:
    python -m scripts.evaluate sidewall-text "205/55 R16 91V DOT 3423"
    python -m scripts.evaluate sidewall data/samples/flancos/   --out data/outputs/
    python -m scripts.evaluate tread    data/samples/bandas/     --out data/outputs/
    python -m scripts.evaluate video    data/samples/coche.mp4   --out data/outputs/

TODO: adaptar entrada/salida al formato exacto que pida Rodi (preguntar en su canal).
"""
import argparse
import json
from pathlib import Path

from business.analyzers import damage_detector, sidewall_parser, sidewall_reader, tread_measurer

IMAGE_EXT = {".jpg", ".jpeg", ".png", ".heic", ".webp"}


def images_in(path: Path) -> list[Path]:
    if path.is_file():
        return [path]
    return sorted(p for p in path.iterdir() if p.suffix.lower() in IMAGE_EXT)


def write(result: dict, name: str, out: Path | None) -> None:
    text = json.dumps(result, ensure_ascii=False, indent=2)
    if out:
        out.mkdir(parents=True, exist_ok=True)
        (out / f"{name}.json").write_text(text, encoding="utf-8")
    print(text)


def main() -> None:
    ap = argparse.ArgumentParser(description="Rodi Vision · script de corrección")
    ap.add_argument("mode", choices=["sidewall-text", "sidewall", "tread", "video"])
    ap.add_argument("input")
    ap.add_argument("--out", type=Path, default=None)
    args = ap.parse_args()

    if args.mode == "sidewall-text":
        write(sidewall_parser.parse(args.input).model_dump(mode="json"), "sidewall_text", args.out)
    elif args.mode == "sidewall":
        for img in images_in(Path(args.input)):
            write(sidewall_reader.read(img).model_dump(mode="json"), img.stem, args.out)
    elif args.mode == "tread":
        # TODO: definir protocolo (¿una carpeta por neumático con 1-3 fotos?)
        imgs = images_in(Path(args.input))
        write(tread_measurer.measure(imgs).model_dump(mode="json"), Path(args.input).stem, args.out)
    elif args.mode == "video":
        damages = damage_detector.detect(Path(args.input))
        write({"damages": [d.model_dump(mode="json") for d in damages]}, Path(args.input).stem, args.out)


if __name__ == "__main__":
    main()
