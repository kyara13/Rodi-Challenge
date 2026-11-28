"""API REST (capa de presentación). Ejecutar desde la raíz:
    uvicorn presentation.api.main:app --reload --host 0.0.0.0
Docs interactivas: http://localhost:8000/docs
"""
import os
from pathlib import Path

from dotenv import load_dotenv

# Leer SIEMPRE el .env de la raíz del proyecto, se arranque uvicorn desde donde se arranque,
# y que mande sobre variables vacías que pudiera tener la terminal.
ENV_FILE = Path(__file__).resolve().parents[2] / ".env"
load_dotenv(ENV_FILE, override=True)

from fastapi import FastAPI  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.staticfiles import StaticFiles  # noqa: E402

from business.media import MEDIA_DIR, MEDIA_URL  # noqa: E402
from presentation.api.routers import analyze, inspections, vehicles  # noqa: E402

app = FastAPI(title="Rodi Vision API", version="0.2.0")

# CORS abierto para que el móvil y el frontend puedan llamar durante la demo
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

app.include_router(analyze.router)
app.include_router(inspections.router)
app.include_router(vehicles.router)

# Fotos subidas, imágenes de control del nivel 3 y fotogramas de daños del nivel 5
MEDIA_DIR.mkdir(parents=True, exist_ok=True)
app.mount(MEDIA_URL, StaticFiles(directory=MEDIA_DIR), name="media")


@app.get("/health")
def health():
    """Para comprobar de un vistazo que el backend ve el .env (sin enseñar las claves)."""
    return {
        "status": "ok",
        "env_file": str(ENV_FILE),
        "env_file_found": ENV_FILE.exists(),
        "gemini_key_loaded": bool(os.getenv("GEMINI_API_KEY")),
        "database_configured": bool(os.getenv("DATABASE_URL")),
        "email_configured": bool(os.getenv("RECEPTION_EMAIL") and os.getenv("SMTP_USER")),
        "webhook_configured": bool(os.getenv("REPORT_WEBHOOK_URL")),
    }
