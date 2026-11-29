from rodi.level1 import decode_tyre_text
from rodi.level2 import spec_from_transcription


def test_spare_tyre_size_with_t_prefix_is_read():
    s = decode_tyre_text("T125/90D17 98M")
    assert (s.prefix, s.width_mm, s.aspect_ratio, s.rim_in, s.load_index, s.speed_symbol) == ("T", 125, 90, 17, 98, "M")


def test_size_put_in_the_brand_field_is_not_a_brand():
    s = spec_from_transcription({"brand": "T125/90D17", "load_speed_text": "98M"})
    assert s.brand is None and s.width_mm == 125 and s.rim_in == 17


def test_real_brand_is_kept():
    assert spec_from_transcription({"brand": "goodyear", "size_text": "205/55R16"}).brand == "Goodyear"
