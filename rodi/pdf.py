"""PDF versions of the customer report (level 4) and the check-in sheet (level 5), ready to send or print."""
import io
from datetime import datetime
from xml.sax.saxutils import escape as _xml_escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from rodi.schemas import POSITION_NAMES, TyreReport, VehicleCheckin

STATUS = {
    "ilegal": ("Ilegal", colors.HexColor("#C5221F")),
    "cambiar": ("Cambiar", colors.HexColor("#E8710A")),
    "planificar": ("Planificar", colors.HexColor("#F9AB00")),
    "correcto": ("Correcto", colors.HexColor("#16803C")),
}
SEVERITY = {"alta": "#C5221F", "media-alta": "#E8710A", "media": "#F9AB00", "media-baja": "#9AA0A6", "baja": "#BDC1C6"}
RODI_YELLOW = colors.HexColor("#F5D000")
RODI_DARK = colors.HexColor("#2D2D2D")

_styles = getSampleStyleSheet()
H1 = ParagraphStyle("h1", parent=_styles["Heading1"], fontSize=18, spaceAfter=4, textColor=RODI_DARK)
H2 = ParagraphStyle("h2", parent=_styles["Heading2"], fontSize=13, spaceBefore=8, spaceAfter=4, textColor=RODI_DARK)
BODY = ParagraphStyle("body", parent=_styles["BodyText"], fontSize=11, leading=14)
SMALL = ParagraphStyle("small", parent=BODY, fontSize=9, leading=11, textColor=colors.HexColor("#5F6368"))


def _esc(v: object) -> str:
    return "" if v is None else _xml_escape(str(v))


def _mm(v) -> str:
    return "-" if v is None else f"{v:.1f}".replace(".", ",")


def _header(title: str, plate: str | None, extra: str | None = None) -> list:
    line = " · ".join(x for x in (f"Matrícula <b>{_esc(plate)}</b>" if plate else None,
                                   _esc(extra) if extra else None,
                                   datetime.now().strftime("%d/%m/%Y %H:%M")) if x)
    bar = Table([[Paragraph("<b>RODI</b> VISION", ParagraphStyle("brand", parent=BODY, fontSize=14, textColor=RODI_DARK))]],
                colWidths=[180 * mm], style=[("BACKGROUND", (0, 0), (-1, -1), RODI_YELLOW),
                                             ("TOPPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 6)])
    return [bar, Spacer(1, 6), Paragraph(_esc(title), H1), Paragraph(line, SMALL), Spacer(1, 6)]


def _build(story: list) -> bytes:
    buf = io.BytesIO()
    SimpleDocTemplate(buf, pagesize=A4, leftMargin=15 * mm, rightMargin=15 * mm,
                      topMargin=12 * mm, bottomMargin=12 * mm, title="Rodi Vision").build(story)
    return buf.getvalue()


def report_pdf(r: TyreReport, plate: str | None = None) -> bytes:
    story = _header("Informe de neumáticos", plate)
    worst = next((STATUS[s] for s in ("ilegal", "cambiar", "planificar", "correcto")
                  if any(t.status == s for t in r.tyres)), ("Sin medir", colors.grey))
    summary = Table([[Paragraph(f"<b>{_esc(r.summary)}</b>", BODY)]], colWidths=[180 * mm],
                    style=[("LINEBEFORE", (0, 0), (0, 0), 6, worst[1]), ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F6F7F8")),
                           ("LEFTPADDING", (0, 0), (-1, -1), 10), ("TOPPADDING", (0, 0), (-1, -1), 8), ("BOTTOMPADDING", (0, 0), (-1, -1), 8)])
    story += [summary, Spacer(1, 8)]

    rows = [["Neumático", "Medida", "Fecha DOT", "Int.", "Centro", "Ext.", "Estado"]]
    style = [("BACKGROUND", (0, 0), (-1, 0), RODI_DARK), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
             ("FONTSIZE", (0, 0), (-1, -1), 10), ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#DADCE0")),
             ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("ALIGN", (3, 0), (5, -1), "CENTER")]
    for i, t in enumerate(r.tyres, start=1):
        s = t.spec
        size = f"{s.width_mm}/{s.aspect_ratio} R{s.rim_in}" if s and s.width_mm and s.aspect_ratio and s.rim_in else "-"
        if s and s.load_index and s.speed_symbol:
            size += f" {s.load_index}{s.speed_symbol}"
        dot = f"{s.dot_week:02d}/{s.dot_year} ({_mm(s.age_years)} años)" if s and s.dot_year and s.dot_week else "-"
        tr = t.tread
        label, color = STATUS.get(t.status, ("Sin medir", colors.grey))
        rows.append([POSITION_NAMES[t.position], size, dot, _mm(tr.inner_mm if tr else None),
                     _mm(tr.center_mm if tr else None), _mm(tr.outer_mm if tr else None), label])
        style += [("BACKGROUND", (6, i), (6, i), color), ("TEXTCOLOR", (6, i), (6, i), colors.white)]
    story += [Table(rows, colWidths=[34 * mm, 36 * mm, 36 * mm, 15 * mm, 17 * mm, 15 * mm, 27 * mm], style=style),
              Paragraph("Profundidad del dibujo en mm. Mínimo legal 1,6 mm; recomendamos cambiar por debajo de 3 mm.", SMALL)]

    if r.recommendations:
        story.append(Paragraph("Recomendaciones", H2))
        story += [Paragraph(f"• {_esc(rec)}", BODY) for rec in r.recommendations]
    km = [t.remaining_km_estimate for t in r.tyres if t.remaining_km_estimate is not None]
    if km and min(km) > 0:
        story += [Spacer(1, 6), Paragraph(f"Estimación orientativa: unos {min(km):,} km hasta el mínimo legal "
                                          "(depende del uso y de la conducción).".replace(",", "."), SMALL)]
    return _build(story)


def checkin_pdf(c: VehicleCheckin, plate: str | None = None, new_ids: set[int] | None = None) -> bytes:
    from rodi.render import checkin_summary

    new_ids = new_ids or set()
    vehicle = " · ".join(x for x in (c.vehicle, c.color) if x) or None
    story = _header("Ficha de recepción del vehículo", plate or c.plate, vehicle)
    story += [Paragraph(_esc(checkin_summary(c)), BODY), Spacer(1, 6)]
    for d in c.damages:
        tag = " <font color='#C5221F'><b>NUEVO</b></font>" if d.id in new_ids else ""
        status = "confirmado" if d.status == "confirmado" else "pendiente de verificar"
        text = [Paragraph(f"<b>{_esc(d.id)}. {_esc(d.zone)}</b>{tag}", BODY),
                Paragraph(_esc(d.description), BODY),
                Paragraph(f"Gravedad: <font color='{SEVERITY.get(d.severity, '#5F6368')}'><b>{_esc(d.severity)}</b></font> · "
                          f"{_esc(status)} · vídeo {int(d.t_start) // 60}:{int(d.t_start) % 60:02d}", SMALL)]
        cells = [[text, ""]]
        img = _frame(d.frame_path, d.bbox)
        if img is not None:
            cells = [[text, img]]
        story += [KeepTogether(Table(cells, colWidths=[95 * mm, 85 * mm],
                                     style=[("VALIGN", (0, 0), (-1, -1), "TOP"),
                                            ("LINEBELOW", (0, 0), (-1, -1), 0.4, colors.HexColor("#DADCE0")),
                                            ("BOTTOMPADDING", (0, 0), (-1, -1), 8)])), Spacer(1, 4)]
    story += [Spacer(1, 18), Table([["Firma del cliente", "Firma del taller"]], colWidths=[90 * mm, 90 * mm],
                                   style=[("LINEABOVE", (0, 0), (0, 0), 0.6, colors.black),
                                          ("LINEABOVE", (1, 0), (1, 0), 0.6, colors.black),
                                          ("FONTSIZE", (0, 0), (-1, -1), 9)])]
    return _build(story)


def _frame(path: str | None, bbox: list[float] | None):
    if not path:
        return None
    try:
        from PIL import Image as PILImage, ImageDraw, ImageOps

        img = ImageOps.exif_transpose(PILImage.open(path)).convert("RGB")
        img.thumbnail((900, 900))
        if bbox and len(bbox) == 4:
            w, h = img.size
            x, y, bw, bh = bbox
            ImageDraw.Draw(img).ellipse([x * w - 12, y * h - 12, (x + bw) * w + 12, (y + bh) * h + 12],
                                        outline=(198, 40, 40), width=max(3, int(min(w, h) / 120)))
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=80)
        buf.seek(0)
        width = 82 * mm
        return Image(buf, width=width, height=width * img.size[1] / img.size[0])
    except Exception:
        return None
