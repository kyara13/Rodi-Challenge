from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from business.domain.models import ActiveCar, CarStatus, Inspection, PlateState, WearForecast, WorkshopDashboard
from business.services import wear_service
from persistence.repositories import inspection_repository

router = APIRouter(prefix="/vehicles", tags=["vehicles"])


@router.get("/history")
def history():
    """Datos para la pantalla de historial (vista vehicle_history)."""
    try:
        return inspection_repository.history()
    except Exception as e:
        raise HTTPException(503, f"Base de datos no disponible: {e}")


@router.get("/dashboard", response_model=WorkshopDashboard)
def dashboard():
    """Taller (últimos 7 días): coches, neumáticos para cambiar, daños por día y clientes a los que avisar."""
    try:
        return wear_service.dashboard()
    except Exception as e:
        raise HTTPException(503, f"Base de datos no disponible: {e}")


@router.get("/active", response_model=list[ActiveCar])
def active():
    """Coches en el taller: última entrada de cada matrícula con su estado (registrado, en proceso, entregado)."""
    try:
        return inspection_repository.active_cars()
    except Exception as e:
        raise HTTPException(503, f"Base de datos no disponible: {e}")


@router.get("/{plate}/state", response_model=PlateState)
def plate_state(plate: str):
    """Al escanear una matrícula: entrada (coche nuevo o que vuelve otro día) o salida (está ahora en el taller)."""
    clean = plate.replace(" ", "").replace("-", "").upper()
    try:
        return inspection_repository.plate_state(clean)
    except Exception:
        return PlateState(plate=clean)  # sin base de datos: se trata como entrada


def _clean(plate: str) -> str:
    return plate.replace(" ", "").replace("-", "").upper()


@router.get("/{plate}/wear", response_model=list[WearForecast])
def wear(plate: str):
    """Ritmo de desgaste de cada neumático (historial en Tiger Data) y cuándo llegará a 3 mm y a 1,6 mm."""
    try:
        return wear_service.forecast(_clean(plate))
    except Exception:
        return []  # sin base de datos no hay historial


@router.post("/{plate}/wear", response_model=list[WearForecast])
def wear_with_current(plate: str, inspection: Inspection):
    """Igual, sumando la inspección que se está haciendo ahora (antes de guardarla)."""
    try:
        return wear_service.forecast(_clean(plate), current=inspection)
    except Exception:
        return []


class StatusChange(BaseModel):
    status: CarStatus


@router.patch("/entries/{entry_id}/status")
def set_status(entry_id: str, body: StatusChange):
    """Cambiar a mano el estado del coche en cualquier momento."""
    try:
        inspection_repository.set_status(entry_id, body.status)
    except Exception as e:
        raise HTTPException(503, str(e))
    return {"entry_id": entry_id, "status": body.status}
