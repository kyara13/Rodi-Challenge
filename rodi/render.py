"""HTML rendering for the customer report (level 4). Printable to PDF from any browser."""
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, select_autoescape

from rodi.schemas import POSITION_NAMES, TyreReport

STATUS_LABELS = {"ilegal": "Ilegal", "cambiar": "Cambiar", "planificar": "Planificar", "correcto": "Correcto"}

_env = Environment(
    loader=FileSystemLoader(Path(__file__).parent / "templates"),
    autoescape=select_autoescape(["html"]),
)


def _fmt(v):
    return "-" if v is None else f"{v:.1f}".replace(".", ",")


def report_html(r: TyreReport, plate: str | None = None) -> str:
    return _env.get_template("report.html").render(
        r=r,
        plate=plate,
        tyres={t.position: t for t in r.tyres},
        names=POSITION_NAMES,
        labels=STATUS_LABELS,
        fmt=_fmt,
    )


def _fmt_t(seconds) -> str:
    try:
        s = int(round(float(seconds)))
    except (TypeError, ValueError):
        return "-"
    return f"{s // 60}:{s % 60:02d}"


def _embed_image(path: str | None, max_side: int = 900, bbox: list[float] | None = None) -> str | None:
    """Inline the frame as a data URI so the sheet is one self-contained file.
    The damage is circled inside the image itself, so it survives download, print and PDF."""
    if not path:
        return None
    try:
        import base64
        import io

        from PIL import Image, ImageDraw, ImageOps

        img = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
        img.thumbnail((max_side, max_side))
        if bbox and len(bbox) == 4:
            w, h = img.size
            x, y, bw, bh = bbox
            pad_w, pad_h = max(bw * w * 0.25, 12), max(bh * h * 0.25, 12)
            box = [x * w - pad_w, y * h - pad_h, (x + bw) * w + pad_w, (y + bh) * h + pad_h]
            stroke = max(3, int(min(w, h) / 120))
            ImageDraw.Draw(img).ellipse(box, outline=(198, 40, 40), width=stroke)
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=82)
        return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
    except Exception:
        return None


def checkin_summary(c) -> str:
    n = len(c.damages)
    if n == 0:
        return "Se ha revisado el exterior del vehículo y no se aprecian desperfectos."
    confirmed = sum(d.status == "confirmado" for d in c.damages)
    serious = sum(d.severity in ("alta", "media-alta") for d in c.damages)
    parts = [f"Se han registrado {n} punto{'s' if n != 1 else ''} en el exterior del vehículo"]
    parts.append(f"{confirmed} confirmado{'s' if confirmed != 1 else ''} y {n - confirmed} pendiente{'s' if n - confirmed != 1 else ''} de verificar")
    text = ", ".join(parts) + "."
    if serious:
        text += f" {serious} de gravedad alta o media-alta."
    return text


def checkin_html(c, date: str | None = None, new_ids: set[int] | None = None) -> str:
    """Level 5 check-in sheet, in the style of Rodi's sample PDFs. new_ids marks damages new since entry."""
    from datetime import datetime

    return _env.get_template("checkin.html").render(
        c=c,
        date=date or datetime.now().strftime("%d/%m/%Y %H:%M"),
        summary=checkin_summary(c),
        images={d.id: _embed_image(d.frame_path, bbox=d.bbox) for d in c.damages},
        new_ids=new_ids or set(),
        fmt_t=_fmt_t,
    )
