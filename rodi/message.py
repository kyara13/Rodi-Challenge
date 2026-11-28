"""Short, ready-to-send WhatsApp messages for workshop customers."""
import math
from urllib.parse import quote

from rodi.level4 import status_for
from rodi.schemas import POSITION_NAMES, TyreReport, TyreResult, VehicleCheckin

_ACTIONS = {
    "cambiar": "cambiar",
    "planificar": "planificar el cambio",
    "ilegal": "ilegal · cambiar cuanto antes",
}


def _depth_mm(tyre: TyreResult) -> float | None:
    if tyre.tread is None:
        return None
    try:
        depth = tyre.tread.min_mm()
    except (AttributeError, TypeError, ValueError):
        return None
    if depth is None or not math.isfinite(float(depth)):
        return None
    return float(depth)


def _format_depth(depth: float) -> str:
    return f"{depth:.1f}".replace(".", ",")


def _remaining_km(report: TyreReport) -> int | None:
    estimates = []
    for tyre in report.tyres:
        value = tyre.remaining_km_estimate
        if value is None:
            continue
        try:
            estimate = int(value)
        except (TypeError, ValueError, OverflowError):
            continue
        if estimate >= 0:
            estimates.append(estimate)
    return min(estimates) if estimates else None


def _format_km(km: int) -> str:
    return f"{km:,}".replace(",", ".")


def customer_message(
    report: TyreReport,
    plate: str,
    checkin: VehicleCheckin | None = None,
    workshop: str = "Rodi Motor Services",
) -> str:
    """Build a concise Spanish WhatsApp message from a tyre report and optional check-in."""
    plate_text = str(plate).strip() if plate is not None else ""
    vehicle_label = f"*{plate_text}*" if plate_text else "tu vehículo"
    lines = [f"¡Hola! 👋 Sobre {vehicle_label}:"]
    has_non_ok = False

    for tyre in report.tyres:
        position = POSITION_NAMES.get(tyre.position, "Neumático")
        depth = _depth_mm(tyre)
        status = tyre.status
        if status is None and depth is not None:
            status = status_for(depth)

        if status == "correcto":
            continue

        has_non_ok = True
        if status in _ACTIONS:
            measurement = f"{_format_depth(depth)} mm" if depth is not None else "dibujo sin medir"
            lines.append(f"*{position}*: {measurement} · {_ACTIONS[status]}.")
        elif depth is None:
            lines.append(f"*{position}*: dibujo pendiente de medir; conviene revisarlo.")
        else:
            lines.append(f"*{position}*: {_format_depth(depth)} mm · revisar.")

    if report.tyres and not has_non_ok:
        lines.append("Los neumáticos están en buen estado 👍")
    elif not report.tyres:
        lines.append("No tenemos datos suficientes para valorar los neumáticos.")

    km = _remaining_km(report)
    if km is not None:
        if km:
            lines.append(f"Estimación prudente: quedan unos {_format_km(km)} km de dibujo.")
        else:
            lines.append("La estimación de dibujo restante es de 0 km.")

    if checkin is not None:
        damages = getattr(checkin, "damages", None) or []
        lines.append(f"Hemos registrado {len(damages)} puntos en la carrocería a la entrada.")

    if has_non_ok:
        lines.append("Respóndenos por aquí y te ayudamos a reservar el cambio.")
    else:
        lines.append("Cualquier duda, respóndenos por aquí.")
    workshop_name = str(workshop).strip() if workshop is not None else ""
    lines.append(f"Un saludo, *{workshop_name or 'Rodi Motor Services'}*.")
    return "\n".join(lines)


def whatsapp_link(text: str, phone: str | None = None) -> str:
    """Return a WhatsApp deep link, percent-encoding the message as UTF-8."""
    digits = "".join(character for character in str(phone or "") if character.isdigit())
    number_path = f"{digits}" if digits else ""
    message_text = text if isinstance(text, str) else ""
    return f"https://wa.me/{number_path}?text={quote(message_text, safe='')}"
