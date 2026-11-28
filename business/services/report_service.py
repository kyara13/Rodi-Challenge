"""Automatización: cuando el mecánico pulsa "Enviar a recepción", sale el correo.

Dos vías (se usan las que estén configuradas en .env):
- SMTP (Gmail con contraseña de aplicación, Outlook...): RECEPTION_EMAIL + SMTP_*
- Webhook de n8n/Make (REPORT_WEBHOOK_URL): recibe el reporte en JSON + el HTML del correo,
  y el flujo visual hace el envío. Es lo más vistoso para la demo.
"""
import json
import os
import smtplib
import urllib.parse
import urllib.request
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from pathlib import Path

from dotenv import load_dotenv
from jinja2 import Environment, FileSystemLoader, select_autoescape

from business.domain.models import Inspection, TireResult

load_dotenv()

POSITIONS = {"FL": "Delantera izq.", "FR": "Delantera dcha.", "RL": "Trasera izq.", "RR": "Trasera dcha."}
STATUS_BG = {"ok": "#E3F4EA", "watch": "#FFF4C2", "replace": "#FFE4D3"}
STATUS_FG = {"ok": "#1B6B3A", "watch": "#7A5B00", "replace": "#A63E00"}
SEVERITY = {"low": "baja", "medium": "media", "high": "alta"}

_env = Environment(loader=FileSystemLoader(Path(__file__).parents[1] / "templates"),
                   autoescape=select_autoescape(["html"]))


def _mm(v):
    return "—" if v is None else f"{v:.1f}".replace(".", ",")


def _eur(v):
    return f"{v:,.2f} €".replace(",", "X").replace(".", ",").replace("X", ".")


def status_label(t: TireResult) -> str:
    if "below_legal_min" in t.reasons:
        return "Ilegal"
    return {"ok": "Correcto", "watch": "Planificar", "replace": "Cambiar"}[t.status]


def headline(i: Inspection, new_ids: set[int] | None = None) -> str:
    if i.kind == "exit":
        n_new = len(new_ids or set())
        return ("Salida · " + (f"{n_new} {'daño nuevo' if n_new == 1 else 'daños nuevos'}" if n_new
                                else "sin daños nuevos") + " · listo para entregar")
    n = i.summary.tires_replace
    parts = []
    if n:
        parts.append(f"{n} {'rueda' if n == 1 else 'ruedas'} a cambiar")
    if any(q.price_code == "alignment" for q in i.quote):
        parts.append("alineación")
    if not parts:
        parts.append("Neumáticos correctos")
    if i.damages:
        parts.append(f"{len(i.damages)} {'daño' if len(i.damages) == 1 else 'daños'} en carrocería")
    return " · ".join(parts)


def subject(i: Inspection, new_ids: set[int] | None = None) -> str:
    car = " ".join(x for x in (i.vehicle.brand, i.vehicle.model) if x)
    return f"{i.plate}{' · ' + car if car else ''} · {headline(i, new_ids)}"


def customer_text(i: Inspection) -> str:
    """Mensaje que recepción puede reenviar al cliente (en español; el resto de idiomas: TODO)."""
    name = f"Hola {i.client_name.split()[0]}, " if i.client_name else "Hola, "
    lines = [f"{name}hemos revisado tu coche {i.plate}."]
    if i.kind == "exit":
        return f"{name}tu coche {i.plate} ya está listo para recoger."
    for q in i.quote:
        if q.reason:
            lines.append(f"- {q.label or q.price_code}: {q.reason}")
    if i.total_eur and i.report_options.include_prices:
        lines.append(f"Presupuesto orientativo: {_eur(i.total_eur)}. Responde SÍ para aprobarlo.")
    return "\n".join(lines)


def whatsapp_link(i: Inspection) -> str | None:
    if not i.client_phone or not i.report_options.include_whatsapp:
        return None
    phone = "".join(ch for ch in i.client_phone if ch.isdigit())
    if len(phone) == 9:
        phone = "34" + phone
    return f"https://wa.me/{phone}?text={urllib.parse.quote(customer_text(i))}"


def render_email(i: Inspection, new_ids: set[int] | None = None) -> str:
    return _env.get_template("reception_email.html").render(
        i=i, positions=POSITIONS, status_bg=STATUS_BG, status_fg=STATUS_FG, severity=SEVERITY,
        status_label=status_label, mm=_mm, eur=_eur, headline=headline(i, new_ids), new_ids=new_ids or set(),
        opts=i.report_options,
        whatsapp=whatsapp_link(i), base_url=os.getenv("PUBLIC_BASE_URL", "").rstrip("/"),
    )


def send(i: Inspection, new_ids: set[int] | None = None) -> dict:
    """Envía el reporte por las vías configuradas. Nunca lanza: devuelve qué ha pasado."""
    html = render_email(i, new_ids)
    result = {"email": "no configurado", "webhook": "no configurado", "subject": subject(i, new_ids)}

    to = i.report_options.reception_email or os.getenv("RECEPTION_EMAIL")
    user, password = os.getenv("SMTP_USER"), os.getenv("SMTP_PASSWORD")
    if to and user and password:
        try:
            msg = MIMEMultipart("alternative")
            msg["Subject"], msg["From"], msg["To"] = subject(i, new_ids), user, to
            msg.attach(MIMEText(customer_text(i), "plain", "utf-8"))
            msg.attach(MIMEText(html, "html", "utf-8"))
            with smtplib.SMTP(os.getenv("SMTP_HOST", "smtp.gmail.com"), int(os.getenv("SMTP_PORT", "587")), timeout=20) as s:
                s.starttls()
                s.login(user, password)
                s.send_message(msg)
            result["email"] = f"enviado a {to}"
        except Exception as e:
            result["email"] = f"error: {e}"

    hook = os.getenv("REPORT_WEBHOOK_URL")
    if hook:
        try:
            body = json.dumps({"subject": subject(i, new_ids), "html": html, "customer_text": customer_text(i),
                               "whatsapp_link": whatsapp_link(i), "to": to,
                               "inspection": i.model_dump(mode="json")}).encode()
            req = urllib.request.Request(hook, data=body, headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=20) as r:
                result["webhook"] = f"ok ({r.status})"
        except Exception as e:
            result["webhook"] = f"error: {e}"
    return result
