"""Script de corrección para Rodi: un JSON por elemento.

El script oficial es grade.py (en la raíz), con el formato que pide el reto:
    python grade.py --level 1 --input transcriptions.txt --out out/l1
    python grade.py --level 2 --input sidewall_photos/  --out out/l2
    python grade.py --level 3 --input tread_photos/     --out out/l3
    python grade.py --level 4 --input car.json          --out out/l4
    python grade.py --level 5 --input videos-360/       --out out/l5

Este archivo solo lo reenvía, para que `python -m scripts.evaluate ...` siga funcionando.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from grade import main  # noqa: E402

if __name__ == "__main__":
    main()
