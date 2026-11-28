from business.domain.models import TireResult, Tread, TreadDepth
from business.rules.tire_rules import evaluate


def tire(inner, center, outer):
    d = TreadDepth(inner=inner, center=center, outer=outer)
    return TireResult(position="RL", tread=Tread(depth_mm=d, min_depth_mm=min(inner, center, outer)))


def test_below_3mm_is_replace():
    assert evaluate(tire(2.7, 2.9, 2.8)).status == "replace"


def test_inner_wear_suggests_alignment():
    r = evaluate(tire(3.5, 4.6, 5.0))
    assert "alignment" in r.recommended_actions


def test_good_tire_ok():
    assert evaluate(tire(6.0, 6.2, 6.1)).status == "ok"
