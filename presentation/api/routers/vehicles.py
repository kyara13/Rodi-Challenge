from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from business.domain.models import ActiveCar, CarStatus, PlateState
from persistence.repositories import inspection_repository

router = APIRouter(prefix="/vehicles", tags=["vehicles"])


@router.get("/history")
def history():
    """Datos para la pantalla de historial (vista vehicle_history)."""
    return inspection_repository.history()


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
