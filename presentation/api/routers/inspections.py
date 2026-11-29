from fastapi import APIRouter, HTTPException
from fastapi.responses import HTMLResponse
from pydantic import BaseModel

from business.domain.models import Inspection, InspectionRow
from business.services import inspection_service, report_service
from persistence.repositories import inspection_repository

router = APIRouter(prefix="/inspections", tags=["inspections"])


class SaveResult(BaseModel):
    inspection: Inspection
    status: dict


@router.get("", response_model=list[InspectionRow])
def list_inspections(plate: str | None = None, limit: int = 100):
    """Historial: entradas y salidas guardadas (opcional: solo una matrícula)."""
    try:
        return inspection_repository.list_recent(plate.replace(" ", "").upper() if plate else None, limit)
    except Exception as e:
        raise HTTPException(503, f"Base de datos no disponible: {e}")


@router.post("/evaluate", response_model=Inspection)
def evaluate(inspection: Inspection):
    """Nivel 4 sin guardar: estado de cada rueda, desgaste, km restantes y presupuesto con su porqué.
    Lo usa la pantalla "Enviar a recepción" para enseñar el resumen antes de enviar."""
    return inspection_service.evaluate(inspection)


@router.post("", response_model=SaveResult)
def create(inspection: Inspection, send_report: bool = True):
    """Guarda la inspección en la base de datos y envía el reporte a recepción (correo / webhook)."""
    saved, status = inspection_service.build_and_save(inspection, send_report=send_report)
    return SaveResult(inspection=saved, status=status)


@router.post("/email-preview", response_class=HTMLResponse)
def email_preview(inspection: Inspection):
    """El correo que recibiría recepción, para verlo en el navegador sin enviarlo."""
    return report_service.render_email(inspection_service.evaluate(inspection))


@router.get("/{inspection_id}", response_model=Inspection)
def get(inspection_id: str):
    try:
        found = inspection_repository.get(inspection_id)
    except Exception as e:
        raise HTTPException(503, f"Base de datos no disponible: {e}")
    if not found:
        raise HTTPException(404, "Inspección no encontrada")
    return found


@router.get("/{inspection_id}/email", response_class=HTMLResponse)
def email(inspection_id: str):
    try:
        found = inspection_repository.get(inspection_id)
    except Exception as e:
        raise HTTPException(503, f"Base de datos no disponible: {e}")
    if not found:
        raise HTTPException(404, "Inspección no encontrada")
    evaluated = inspection_service.evaluate(found)
    new_ids = inspection_service.new_damage_numbers(evaluated)
    return report_service.render_email(evaluated, new_ids)
