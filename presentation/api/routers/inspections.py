from fastapi import APIRouter

from business.domain.models import Inspection
from business.services import inspection_service

router = APIRouter(prefix="/inspections", tags=["inspections"])


@router.post("", response_model=Inspection)
def create(inspection: Inspection):
    """Nivel 4: recibe los resultados, aplica reglas y presupuesto, y lo guarda."""
    return inspection_service.build_and_save(inspection)

# TODO: GET /inspections/{id}, GET /inspections/{id}/compare (entrada vs salida)
