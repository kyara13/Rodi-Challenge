"""API REST (capa de presentación). Ejecutar desde la raíz:
    uvicorn presentation.api.main:app --reload --host 0.0.0.0
Docs interactivas: http://localhost:8000/docs
"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from presentation.api.routers import analyze, inspections, vehicles

app = FastAPI(title="Rodi Vision API", version="0.1.0")

# CORS abierto para que el móvil y el frontend puedan llamar durante la demo
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

app.include_router(analyze.router)
app.include_router(inspections.router)
app.include_router(vehicles.router)


@app.get("/health")
def health():
    return {"status": "ok"}
