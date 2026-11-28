"""Extra: compare the check-in (entry) with the check-out (exit) walkaround.

Answers the question from Rodi's deck: "was this scratch already there?"
A damage at exit is "new" when no entry damage shares its area (front/rear, left/right, part).
"""
import re
import unicodedata

from rodi.schemas import Damage, VehicleCheckin

SIDES = ("izquierd", "derech")
ENDS = ("delanter", "traser")
PARTS = ("paragolpes", "puerta", "aleta", "capo", "techo", "llanta", "rueda", "faro", "piloto",
         "retrovisor", "porton", "maletero", "estribo", "taloner", "luna", "parabrisas", "tapacubos")


def _norm(text: str) -> str:
    t = unicodedata.normalize("NFKD", text.lower())
    return "".join(ch for ch in t if not unicodedata.combining(ch))


def _keys(d: Damage) -> tuple[set, set, set]:
    t = _norm(d.zone + " " + d.description)
    words = set(re.findall(r"[a-z]+", t))
    def has(stem):
        return any(w.startswith(stem) for w in words)
    return ({s for s in SIDES if has(s)}, {e for e in ENDS if has(e)}, {p for p in PARTS if has(p)})


def same_area(a: Damage, b: Damage) -> bool:
    sa, ea, pa = _keys(a)
    sb, eb, pb = _keys(b)
    if pa and pb and not (pa & pb):
        return False
    if sa and sb and not (sa & sb):
        return False
    if ea and eb and not (ea & eb):
        return False
    return bool((pa & pb) or ((sa & sb) and (ea & eb)))


def new_damages(entry: VehicleCheckin, exit_: VehicleCheckin) -> list[Damage]:
    """Damages seen at exit with no matching damage at entry."""
    return [d for d in exit_.damages if not any(same_area(d, e) for e in entry.damages)]
