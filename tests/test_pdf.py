import numpy as np
from PIL import Image

from rodi import level4, pdf
from rodi.level1 import decode_tyre_text
from rodi.schemas import Damage, TreadDepth, TyreResult, VehicleCheckin


def test_report_pdf_has_content():
    tyres = [TyreResult(position=p, spec=decode_tyre_text("205/55 R16 91V DOT 2319"),
                        tread=TreadDepth(inner_mm=d, center_mm=d + 0.5, outer_mm=d + 0.3))
             for p, d in zip(("DI", "DD", "TI", "TD"), (1.2, 2.5, 3.5, 6.0))]
    data = pdf.report_pdf(level4.build_report(tyres), "1234ABC")
    assert data.startswith(b"%PDF") and len(data) > 2000


def test_checkin_pdf_with_frame(tmp_path):
    frame = tmp_path / "damage_1.jpg"
    Image.fromarray(np.full((300, 400, 3), 120, np.uint8)).save(frame)
    c = VehicleCheckin(plate="1234ABC", damages=[
        Damage(id=1, zone="Puerta trasera derecha", description="Rayada horizontal", severity="media",
               t_start=12, t_end=14, frame_path=str(frame), bbox=[0.3, 0.3, 0.2, 0.1], status="confirmado"),
        Damage(id=2, zone="Llanta delantera izquierda", description="Rozadura", severity="baja", t_start=30, t_end=31)])
    data = pdf.checkin_pdf(c, new_ids={2})
    assert data.startswith(b"%PDF") and len(data) > 3000
