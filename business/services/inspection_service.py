"""Orquesta un caso de uso completo: reglas → presupuesto → guardar → avisar a recepción."""
from rodi import checkout
from rodi.schemas import VehicleCheckin

from business.analyzers.damage_detector import to_rodi
from business.domain.models import Inspection, Summary
from business.rules import tire_rules
from business.services import quote_service, report_service
from persistence.repositories import inspection_repository


def evaluate(inspection: Inspection) -> Inspection:
    """Reglas + presupuesto + resumen, sin guardar (lo usa la pantalla de resumen del mecánico).
    La salida no lleva presupuesto: solo el vídeo 360° para comparar con la entrada."""
    inspection.tires = [tire_rules.evaluate(t) for t in inspection.tires]
    inspection.quote = quote_service.build_quote(inspection) if inspection.kind == "entry" else []
    inspection.total_eur = round(sum(q.unit_price_eur * q.quantity for q in inspection.quote), 2)
    inspection.summary = Summary(
        tires_ok=sum(t.status == "ok" for t in inspection.tires),
        tires_watch=sum(t.status == "watch" for t in inspection.tires),
        tires_replace=sum(t.status == "replace" for t in inspection.tires),
        damages=len(inspection.damages),
    )
    return inspection


def new_damage_numbers(inspection: Inspection) -> set[int]:
    """En la salida: daños que no estaban en la última entrada de la matrícula."""
    if inspection.kind != "exit":
        return set()
    try:
        before = inspection_repository.latest_entry_damages(inspection.plate)
    except Exception:
        return set()
    entry = VehicleCheckin(damages=[to_rodi(d) for d in before])
    exit_ = VehicleCheckin(damages=[to_rodi(d) for d in inspection.damages])
    return {d.id for d in checkout.new_damages(entry, exit_)}


def build_and_save(inspection: Inspection, send_report: bool = True) -> tuple[Inspection, dict]:
    inspection = evaluate(inspection)
    status: dict = {}
    try:
        inspection.inspection_id = inspection_repository.save(inspection)
        status["database"] = "guardado"
    except Exception as e:  # sin base de datos el correo sale igual: la demo no se para
        status["database"] = f"error: {e}"
    new_ids = new_damage_numbers(inspection)
    status["new_damages"] = sorted(new_ids)
    # Presupuesto rechazado: se guarda la visita, pero no se avisa a recepción
    if inspection.kind == "entry" and inspection.decision == "rejected":
        send_report = False
        status["email"] = status["webhook"] = "no enviado (presupuesto rechazado)"
        status["subject"] = f"{inspection.plate} · presupuesto rechazado"
    if send_report:
        status.update(report_service.send(inspection, new_ids))
        if inspection.inspection_id and ("enviado" in status.get("email", "") or status.get("webhook", "").startswith("ok")):
            try:
                inspection_repository.mark_report_sent(inspection.inspection_id)
            except Exception:
                pass
    return inspection, status
