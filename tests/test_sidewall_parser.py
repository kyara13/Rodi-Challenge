from business.analyzers.sidewall_parser import parse


def test_example_from_rodi_slides():
    r = parse("205/55 R16 91V DOT 3423")
    assert (r.width_mm, r.aspect_ratio, r.rim_inches) == (205, 55, 16)
    assert r.load_kg == 615 and r.speed_kmh == 240
    assert r.dot.week == 34 and r.dot.year == 2023
