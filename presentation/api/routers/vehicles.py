from fastapi import APIRouter

from persistence.repositories import inspection_repository

router = APIRouter(prefix="/vehicles", tags=["vehicles"])


@router.get("/history")
def history():
    """Datos para la pantalla de historial (vista vehicle_history)."""
    return inspection_repository.history()
